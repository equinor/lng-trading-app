from __future__ import annotations

import datetime as dt
import math
from collections import Counter, defaultdict
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from app.core.cache import TTLCache
from app.features.plant_outages.repository import PlantOutagesRepository
from app.features.plant_outages.schemas import (
    CountryFacet,
    Facets,
    OutageEvent,
    OverviewResponse,
    PlantRow,
    SourceFacet,
    SourceSummary,
    Summary,
)

# The table changes at most daily, so one cached snapshot serves every filter combination.
_TTL = 900.0

# Sources in the order the timeline draws them, top to bottom.
SOURCE_ORDER = ["WoodMac", "Kpler", "Platts", "Kayrros"]
_SOURCE_NAMES = {name.upper(): name for name in SOURCE_ORDER}
OUTAGE_TYPES = {"planned", "unplanned"}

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


@dataclass(frozen=True)
class _Event:
    id: str
    plant: str
    train: str | None
    country: str
    source: str
    level: str
    outage_type: str
    start: dt.date
    end: dt.date | None
    open_ended: bool
    date_precision: str | None
    duration_days: int | None
    offline_mmtpa: float | None
    total_mmtpa: float | None
    lost_mt: float | None
    confidence: str | None
    comment: str | None


def _number(value: Any) -> float | None:
    if value is None:
        return None
    number = float(value)
    return None if math.isnan(number) else number


def _source_name(value: Any) -> str:
    text = str(value or "").strip()
    return _SOURCE_NAMES.get(text.upper(), text.title() or "Unknown")


def _is_active(event: _Event, today: dt.date) -> bool:
    if event.start > today:
        return False
    if event.end is None or event.end >= today:
        return True
    return event.open_ended and today - event.end <= _OPEN_ENDED_GRACE


def _source_rank(name: str) -> int:
    return SOURCE_ORDER.index(name) if name in SOURCE_ORDER else len(SOURCE_ORDER)


class PlantOutagesService:
    def __init__(
        self,
        repo: PlantOutagesRepository,
        clock: Callable[[], dt.date] | None = None,
    ) -> None:
        self._repo = repo
        self._events: TTLCache[list[_Event]] = TTLCache(_TTL)
        self._clock = clock or (lambda: dt.datetime.now(dt.timezone.utc).date())

    def overview(
        self,
        countries: set[str],
        sources: set[str],
        outage_types: set[str],
        start: dt.date | None,
        end: dt.date | None,
    ) -> OverviewResponse:
        """Outage events for the chosen countries, sources, type and period, grouped by plant.

        An empty set means everything. An event is in the period when it overlaps it, and an event
        with no end date counts as still running.
        """
        if start and end and start > end:
            raise ValueError("start must not be after end")
        unknown_types = outage_types - OUTAGE_TYPES
        if unknown_types:
            raise ValueError(f"outage types must be {sorted(OUTAGE_TYPES)}")

        today = self._clock()
        everything = self._events.get_or_load(self._load)

        chosen = [
            event
            for event in everything
            if (not countries or event.country in countries)
            and (not sources or event.source in sources)
            and (not outage_types or event.outage_type in outage_types)
            and (end is None or event.start <= end)
            and (start is None or event.end is None or event.end >= start)
        ]
        chosen.sort(key=lambda e: (e.country, e.plant, _source_rank(e.source), e.start))

        active = {event.id: _is_active(event, today) for event in chosen}
        return OverviewResponse(
            today=today,
            start=start,
            end=end,
            facets=self._facets(everything),
            plants=self._plants(chosen, active),
            events=[
                OutageEvent(
                    **{
                        field: getattr(event, field)
                        for field in _Event.__dataclass_fields__
                    },
                    active=active[event.id],
                )
                for event in chosen
            ],
            summary=self._summary(chosen, active),
        )

    def _load(self) -> list[_Event]:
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

        events = []
        for row in rows:
            plant = str(row["plant_name"])
            duration = row.get("duration_days")
            events.append(
                _Event(
                    id=str(row["event_id"]),
                    plant=plant,
                    train=row.get("train_name") or None,
                    country=plant_country.get(plant)
                    or _COUNTRY_FALLBACK.get(plant, UNKNOWN_COUNTRY),
                    source=_source_name(row.get("source")),
                    level=str(row.get("asset_level") or "plant"),
                    outage_type=str(row.get("outage_type") or "").lower(),
                    start=row["start_date"],
                    end=row.get("end_date"),
                    open_ended=bool(row.get("is_open_ended")),
                    date_precision=row.get("date_precision") or None,
                    duration_days=int(duration) if duration is not None else None,
                    offline_mmtpa=_number(row.get("offline_capacity_mmtpa")),
                    total_mmtpa=_number(row.get("total_capacity_mmtpa")),
                    lost_mt=_number(row.get("lost_volume_mt")),
                    confidence=row.get("confidence") or None,
                    comment=row.get("comment") or None,
                )
            )
        return events

    @staticmethod
    def _facets(events: list[_Event]) -> Facets:
        plants_by_country: dict[str, set[str]] = defaultdict(set)
        events_by_country: Counter[str] = Counter()
        events_by_source: Counter[str] = Counter()
        for event in events:
            plants_by_country[event.country].add(event.plant)
            events_by_country[event.country] += 1
            events_by_source[event.source] += 1
        return Facets(
            countries=[
                CountryFacet(
                    name=name,
                    plants=len(plants_by_country[name]),
                    events=events_by_country[name],
                )
                for name in sorted(plants_by_country)
            ],
            sources=[
                SourceFacet(name=name, events=events_by_source[name])
                for name in sorted(events_by_source, key=_source_rank)
            ],
            first_date=min((e.start for e in events), default=None),
            last_date=max((e.end or e.start for e in events), default=None),
        )

    @staticmethod
    def _plants(events: list[_Event], active: dict[str, bool]) -> list[PlantRow]:
        grouped: dict[tuple[str, str], list[_Event]] = defaultdict(list)
        for event in events:
            grouped[(event.country, event.plant)].append(event)
        return [
            PlantRow(
                plant=plant,
                country=country,
                events=len(rows),
                active_events=sum(active[e.id] for e in rows),
                sources=sorted({e.source for e in rows}, key=_source_rank),
            )
            for (country, plant), rows in sorted(grouped.items())
        ]

    @staticmethod
    def _summary(events: list[_Event], active: dict[str, bool]) -> Summary:
        by_source: dict[str, list[_Event]] = defaultdict(list)
        for event in events:
            by_source[event.source].append(event)
        # Sources report the same outages, so these figures are per source and are not added up.
        return Summary(
            plants=len({e.plant for e in events}),
            plants_out_now=len({e.plant for e in events if active[e.id]}),
            events=len(events),
            active_events=sum(active.values()),
            planned=sum(e.outage_type == "planned" for e in events),
            unplanned=sum(e.outage_type == "unplanned" for e in events),
            by_source=[
                SourceSummary(
                    source=name,
                    events=len(rows),
                    plants=len({e.plant for e in rows}),
                    active_events=sum(active[e.id] for e in rows),
                    lost_mt=round(sum(e.lost_mt or 0.0 for e in rows), 3),
                )
                for name, rows in sorted(
                    by_source.items(), key=lambda i: _source_rank(i[0])
                )
            ],
        )
