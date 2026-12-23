from __future__ import annotations

import datetime as dt
import hashlib
import math
import re
from collections import Counter, defaultdict
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from app.core.cache import TTLCache
from app.features.plant_outages.repository import PlantOutagesRepository
from app.features.plant_outages.schemas import (
    CountryFacet,
    Facets,
    Outage,
    OverviewResponse,
    PlantRow,
    SourceFacet,
    SourceReport,
    SourceSummary,
    Summary,
)

# The table changes at most daily, so one cached snapshot serves every filter combination.
_TTL = 900.0

# Sources in the order the page lists them.
SOURCE_ORDER = ["WoodMac", "Kpler", "Platts", "Kayrros"]
_SOURCE_NAMES = {name.upper(): name for name in SOURCE_ORDER}
OUTAGE_TYPES = {"planned", "unplanned"}

# Better precision first. A source with worse precision never widens an outage's dates.
_PRECISION_RANK = {"day": 0, "day_from_comment": 1, "month": 2}
_WORST_PRECISION = "month"

# The sources spell some countries differently.
_COUNTRY_ALIASES = {"Russian Federation": "Russia", "UAE": "United Arab Emirates"}
# Plants that one source reports without a country and no other source covers.
_COUNTRY_FALLBACK = {
    "Yemen LNG": "Yemen",
    "Portovaya LNG": "Russia",
    "Cameroon FLNG": "Cameroon",
}
UNKNOWN_COUNTRY = "Unknown"

# A satellite-observed outage that is still open ends on the last day it was seen, so an
# open-ended event that ended this recently still counts as under way.
_OPEN_ENDED_GRACE = dt.timedelta(days=7)

# The silver build's rule for `train_no`: the last "Train N" or "TN" in the train name, so
# "Train 1", "Cameron LNG T1" and "Sabine Pass Export Train 5 Train 5" all give their number.
_TRAIN_NUMBER = re.compile(r"\b(?:Train\s*|T)(\d+)\b", re.IGNORECASE)


def train_number(train_name: str | None) -> int | None:
    """`train_no` as the silver build would set it, for rows that come without the column."""
    if not train_name:
        return None
    found = _TRAIN_NUMBER.findall(train_name)
    return int(found[-1]) if found else None


@dataclass(frozen=True)
class _Report:
    event_id: str
    outage_id: str
    parent_id: str
    source: str
    train_name: str | None
    train_no: int | None
    # "train" or "plant": the grain the silver step settled on for this row
    grain: str
    train_basis: str | None
    plant_wide: bool
    outage_type: str
    start: dt.date
    end: dt.date | None
    open_ended: bool
    date_precision: str
    duration_days: int | None
    offline_mmtpa: float | None
    total_mmtpa: float | None
    lost_mt: float | None
    confidence: str | None
    comment: str | None
    attribution_note: str | None

    @property
    def train(self) -> str | None:
        """The train label the page groups by: "T2", or the source's own name when it has no number."""
        if self.grain != "train":
            return None
        if self.train_no is not None:
            return f"T{self.train_no}"
        return self.train_name or None


# How firmly a report knows its train, best first.
_BASIS_RANK = {"source": 0, "comment": 1, "comment_split": 2, "inferred": 3}


@dataclass
class _Outage:
    id: str
    plant: str
    country: str
    reports: list[_Report] = field(default_factory=list)

    # Derived once all reports are in.
    parent_id: str = ""
    train: str | None = None
    train_no: int | None = None
    train_basis: str | None = None
    plant_wide: bool = False
    outage_type: str = "unplanned"
    types_disagree: bool = False
    start: dt.date = dt.date.min
    end: dt.date | None = None
    open_ended: bool = False
    date_precision: str = _WORST_PRECISION
    offline_mmtpa: float | None = None
    sources: list[str] = field(default_factory=list)
    # Trains the reports name when they cover several (a WoodMac allocation across trains)
    trains_covered: list[str] = field(default_factory=list)
    # A run of WoodMac month-only rows folded into one outage, not an observed event
    allocation: bool = False

    def finish(self) -> None:
        reports = self.reports
        self.sources = sorted({r.source for r in reports}, key=_source_rank)
        self.parent_id = next((r.parent_id for r in reports if r.parent_id), self.id)
        self.plant_wide = any(r.plant_wide for r in reports)
        self.allocation = all(
            r.source == "WoodMac" and r.date_precision == "month" for r in reports
        )

        # The silver step matches within one train slot, so train-level reports agree; the
        # firmest basis among them is the outage's. A folded WoodMac run can span several
        # trains, and is then plant-level with the trains listed.
        on_train = sorted(
            (r for r in reports if r.train),
            key=lambda r: _BASIS_RANK.get(r.train_basis or "", 9),
        )
        named = sorted({r.train for r in on_train if r.train}, key=_train_sort_key)
        # A folded run that also has plant-level rows is plant-level, whatever train it names.
        mixed_grain = self.allocation and any(r.train is None for r in reports)
        if len(named) == 1 and not mixed_grain:
            self.train = on_train[0].train
            self.train_no = on_train[0].train_no
            self.train_basis = on_train[0].train_basis
        elif named:
            self.trains_covered = named

        # A planned outage is something the plant announced; a satellite can only see that
        # a train is off, so an announced-planned report wins.
        types = {r.outage_type for r in reports}
        self.outage_type = "planned" if "planned" in types else "unplanned"
        self.types_disagree = len(types & OUTAGE_TYPES) > 1

        best = min(_PRECISION_RANK.get(r.date_precision, 9) for r in reports)
        dated = [r for r in reports if _PRECISION_RANK.get(r.date_precision, 9) == best]
        self.date_precision = dated[0].date_precision
        self.start = min(r.start for r in dated)
        self.end = (
            None if any(r.end is None for r in dated) else max(r.end for r in dated)
        )  # type: ignore[type-var]
        self.open_ended = any(r.open_ended for r in dated)

        figures = [r.offline_mmtpa for r in reports if r.offline_mmtpa is not None]
        self.offline_mmtpa = max(figures) if figures else None

    @property
    def duration_days(self) -> int | None:
        return None if self.end is None else (self.end - self.start).days + 1


def _number(value: Any) -> float | None:
    if value is None:
        return None
    number = float(value)
    return None if math.isnan(number) else number


def _source_name(value: Any) -> str:
    text = str(value or "").strip()
    return _SOURCE_NAMES.get(text.upper(), text.title() or "Unknown")


def _source_rank(name: str) -> int:
    return SOURCE_ORDER.index(name) if name in SOURCE_ORDER else len(SOURCE_ORDER)


def _train_sort_key(label: str) -> tuple[int, int | str]:
    """ "T1".."T9" in number order, then named trains alphabetically."""
    if label.startswith("T") and label[1:].isdigit():
        return (0, int(label[1:]))
    return (1, label)


def _is_active(
    start: dt.date, end: dt.date | None, open_ended: bool, today: dt.date
) -> bool:
    if start > today:
        return False
    if end is None or end >= today:
        return True
    return open_ended and today - end <= _OPEN_ENDED_GRACE


class PlantOutagesService:
    def __init__(
        self,
        repo: PlantOutagesRepository,
        clock: Callable[[], dt.date] | None = None,
    ) -> None:
        self._repo = repo
        self._outages: TTLCache[list[_Outage]] = TTLCache(_TTL)
        self._clock = clock or (lambda: dt.datetime.now(dt.timezone.utc).date())

    def overview(
        self,
        countries: set[str],
        sources: set[str],
        outage_types: set[str],
        start: dt.date | None,
        end: dt.date | None,
    ) -> OverviewResponse:
        """Outages for the chosen countries, sources, type and period, grouped by plant.

        An empty set means everything. An outage is in the period when it overlaps it, and one
        with no end date counts as still running. Choosing sources keeps the outages those
        sources report; the other sources' reports of the same outage stay attached.
        """
        if start and end and start > end:
            raise ValueError("start must not be after end")
        unknown_types = outage_types - OUTAGE_TYPES
        if unknown_types:
            raise ValueError(f"outage types must be {sorted(OUTAGE_TYPES)}")

        today = self._clock()
        everything = self._outages.get_or_load(self._load)

        chosen = [
            outage
            for outage in everything
            if (not countries or outage.country in countries)
            and (not sources or any(s in sources for s in outage.sources))
            and (not outage_types or outage.outage_type in outage_types)
            and (end is None or outage.start <= end)
            and (start is None or outage.end is None or outage.end >= start)
        ]
        chosen.sort(
            key=lambda o: (
                o.country,
                o.plant,
                _train_sort_key(o.train) if o.train else (-1, 0),
                o.start,
            )
        )

        active = {o.id: _is_active(o.start, o.end, o.open_ended, today) for o in chosen}
        return OverviewResponse(
            today=today,
            start=start,
            end=end,
            facets=self._facets(everything),
            plants=self._plants(chosen, active),
            outages=[self._to_schema(o, active[o.id]) for o in chosen],
            summary=self._summary(chosen, active),
        )

    @staticmethod
    def _to_schema(outage: _Outage, active: bool) -> Outage:
        return Outage(
            id=outage.id,
            parent_id=outage.parent_id,
            plant=outage.plant,
            country=outage.country,
            train_no=outage.train_no,
            train=outage.train,
            train_basis=outage.train_basis,
            trains_covered=outage.trains_covered,
            plant_wide=outage.plant_wide,
            allocation=outage.allocation,
            outage_type=outage.outage_type,
            types_disagree=outage.types_disagree,
            start=outage.start,
            end=outage.end,
            open_ended=outage.open_ended,
            active=active,
            date_precision=outage.date_precision,
            duration_days=outage.duration_days,
            offline_mmtpa=outage.offline_mmtpa,
            sources=outage.sources,
            reports=[
                SourceReport(
                    event_id=r.event_id,
                    source=r.source,
                    train=r.train_name,
                    train_basis=r.train_basis,
                    outage_type=r.outage_type,
                    start=r.start,
                    end=r.end,
                    open_ended=r.open_ended,
                    date_precision=r.date_precision,
                    duration_days=r.duration_days,
                    offline_mmtpa=r.offline_mmtpa,
                    total_mmtpa=r.total_mmtpa,
                    lost_mt=r.lost_mt,
                    confidence=r.confidence,
                    comment=r.comment,
                    attribution_note=r.attribution_note,
                )
                for r in sorted(
                    outage.reports, key=lambda r: (_source_rank(r.source), r.start)
                )
            ],
        )

    def _load(self) -> list[_Outage]:
        rows = self._repo.events()

        # One country per plant: the commonest spelling the sources use, since a plant is a single
        # row on the timeline.
        votes: dict[str, Counter[str]] = defaultdict(Counter)
        for row in rows:
            country = str(row.get("country") or "").strip()
            if country:
                votes[str(row["plant_name"])][
                    _COUNTRY_ALIASES.get(country, country)
                ] += 1
        plant_country = {
            plant: count.most_common(1)[0][0] for plant, count in votes.items()
        }

        outages: dict[str, _Outage] = {}
        for row in _fold_month_runs(rows):
            plant = str(row["plant_name"])
            report = _report(row)
            outage = outages.get(report.outage_id)
            if outage is None:
                outage = outages[report.outage_id] = _Outage(
                    id=report.outage_id,
                    plant=plant,
                    country=plant_country.get(plant)
                    or _COUNTRY_FALLBACK.get(plant, UNKNOWN_COUNTRY),
                )
            outage.reports.append(report)
        for outage in outages.values():
            outage.finish()
        return list(outages.values())

    @staticmethod
    def _facets(outages: list[_Outage]) -> Facets:
        plants_by_country: dict[str, set[str]] = defaultdict(set)
        outages_by_country: Counter[str] = Counter()
        outages_by_source: Counter[str] = Counter()
        for outage in outages:
            plants_by_country[outage.country].add(outage.plant)
            outages_by_country[outage.country] += 1
            for source in outage.sources:
                outages_by_source[source] += 1
        return Facets(
            countries=[
                CountryFacet(
                    name=name,
                    plants=len(plants_by_country[name]),
                    outages=outages_by_country[name],
                )
                for name in sorted(plants_by_country)
            ],
            sources=[
                SourceFacet(name=name, outages=outages_by_source[name])
                for name in sorted(outages_by_source, key=_source_rank)
            ],
            first_date=min((o.start for o in outages), default=None),
            last_date=max((o.end or o.start for o in outages), default=None),
        )

    @staticmethod
    def _plants(outages: list[_Outage], active: dict[str, bool]) -> list[PlantRow]:
        grouped: dict[tuple[str, str], list[_Outage]] = defaultdict(list)
        for outage in outages:
            grouped[(outage.country, outage.plant)].append(outage)
        return [
            PlantRow(
                plant=plant,
                country=country,
                outages=len(rows),
                active_outages=sum(active[o.id] for o in rows),
                sources=sorted({s for o in rows for s in o.sources}, key=_source_rank),
                trains=sorted({o.train for o in rows if o.train}, key=_train_sort_key),  # type: ignore[arg-type]
            )
            for (country, plant), rows in sorted(grouped.items())
        ]

    @staticmethod
    def _summary(outages: list[_Outage], active: dict[str, bool]) -> Summary:
        by_source: dict[str, list[_Outage]] = defaultdict(list)
        for outage in outages:
            for source in outage.sources:
                by_source[source].append(outage)
        # Sources report the same outages, so these figures are per source and are not added up.
        return Summary(
            plants=len({o.plant for o in outages}),
            plants_out_now=len({o.plant for o in outages if active[o.id]}),
            outages=len(outages),
            active_outages=sum(active.values()),
            planned=sum(o.outage_type == "planned" for o in outages),
            unplanned=sum(o.outage_type == "unplanned" for o in outages),
            multi_source=sum(len(o.sources) > 1 for o in outages),
            by_source=[
                SourceSummary(
                    source=name,
                    outages=len(rows),
                    sole_outages=sum(len(o.sources) == 1 for o in rows),
                    plants=len({o.plant for o in rows}),
                    active_outages=sum(active[o.id] for o in rows),
                    lost_mt=round(
                        sum(
                            r.lost_mt or 0.0
                            for o in rows
                            for r in o.reports
                            if r.source == name
                        ),
                        3,
                    ),
                )
                for name, rows in sorted(
                    by_source.items(), key=lambda i: _source_rank(i[0])
                )
            ],
        )


def _is_month_allocation(row: dict[str, Any]) -> bool:
    return (
        _source_name(row.get("source")) == "WoodMac"
        and str(row.get("date_precision") or "") == "month"
    )


def _fold_month_runs(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Give WoodMac's month-only rows one outage per run of months with the same story.

    WoodMac publishes a monthly capacity loss per train with a comment, and repeats the comment
    for every month and train an event touches; a Qatar shutdown is 114 rows. The silver step
    leaves these out of its matching, so each row would be an outage of its own. Rows at one
    plant with the same comment and type, in consecutive months, become one outage (and one
    parent) instead; the rows stay as its reports. Rows with dated comments or any other source
    are returned as they are.
    """
    kept: list[dict[str, Any]] = []
    runs: dict[tuple[str, str, str], list[dict[str, Any]]] = defaultdict(list)
    for row in rows:
        if _is_month_allocation(row):
            key = (
                str(row["plant_name"]),
                str(row.get("outage_type") or "").lower(),
                str(row.get("comment") or "").strip(),
            )
            runs[key].append(row)
        else:
            kept.append(row)

    for (plant, outage_type, comment), members in runs.items():
        members.sort(key=lambda r: (r["start_date"], r.get("train_no") or 0))
        run_start: dt.date | None = None
        run_end: dt.date | None = None
        for row in members:
            start: dt.date = row["start_date"]
            end: dt.date = row.get("end_date") or start
            # The next month starts the day after this one ends; a gap is a new run.
            if run_end is None or start > run_end + dt.timedelta(days=1):
                run_start, run_end = start, end
            elif end > run_end:
                run_end = end
            digest = hashlib.sha1(comment.encode("utf-8")).hexdigest()[:8]
            outage_id = f"{_slug(plant)}_wm_{outage_type}_{digest}_{run_start:%Y%m}"
            kept.append({**row, "outage_id": outage_id, "parent_outage_id": outage_id})
    return kept


def _slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", text.lower()).strip("_")


def _report(row: dict[str, Any]) -> _Report:
    precision = str(row.get("date_precision") or "day")
    start = row["start_date"]
    end = row.get("end_date")
    duration = row.get("duration_days")
    # A WoodMac month bucket whose comment gives the days: the days are the better dates.
    if precision == "day_from_comment" and row.get("comment_start_date"):
        start = row["comment_start_date"]
        end = row.get("comment_end_date") or end
        duration = None if end is None else (end - start).days + 1
    train_name = row.get("train_name") or None
    train_no = row.get("train_no")
    if train_no is None:
        train_no = train_number(train_name)
    event_id = str(row["event_id"])
    outage_id = str(row.get("outage_id") or event_id)
    # Rows from an older silver build have no grain: a named train is train grain.
    grain = str(row.get("grain") or ("train" if train_name else "plant"))
    basis = row.get("train_basis")
    if grain == "train" and not basis:
        basis = "source"
    return _Report(
        event_id=event_id,
        # Every row should carry an outage_id; a row without one is an outage of its own.
        outage_id=outage_id,
        parent_id=str(row.get("parent_outage_id") or outage_id),
        source=_source_name(row.get("source")),
        train_name=train_name,
        train_no=int(train_no) if train_no is not None else None,
        grain=grain,
        train_basis=str(basis) if basis and basis != "none" else None,
        plant_wide=bool(row.get("is_plant_wide")),
        outage_type=str(row.get("outage_type") or "").lower(),
        start=start,
        end=end,
        open_ended=bool(row.get("is_open_ended")),
        date_precision=precision,
        duration_days=int(duration) if duration is not None else None,
        offline_mmtpa=_number(row.get("offline_capacity_mmtpa")),
        total_mmtpa=_number(row.get("total_capacity_mmtpa")),
        lost_mt=_number(row.get("lost_volume_mt")),
        confidence=row.get("confidence") or None,
        comment=row.get("comment") or None,
        attribution_note=row.get("attribution_note") or None,
    )
