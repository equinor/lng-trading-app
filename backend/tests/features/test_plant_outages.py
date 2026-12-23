import datetime as dt
from typing import Any

import pytest

from app.features.plant_outages.service import PlantOutagesService

TODAY = dt.date(2026, 12, 3)


class FakeRepository:
    def __init__(self, rows: list[dict[str, Any]]) -> None:
        self.rows = rows
        self.calls = 0

    def events(self) -> list[dict[str, Any]]:
        self.calls += 1
        return self.rows


def _row(
    event_id: str,
    plant: str,
    start: dt.date,
    end: dt.date | None,
    *,
    country: str | None = "United States",
    source: str = "WOODMAC",
    outage_type: str = "planned",
    open_ended: bool = False,
    lost: float | None = 1.0,
    outage_id: str | None = None,
    train: str | None = None,
    train_no: int | None = None,
    precision: str = "day",
    comment_start: dt.date | None = None,
    comment_end: dt.date | None = None,
    offline: float | None = 2.0,
    parent: str | None = None,
    plant_wide: bool = False,
    basis: str | None = None,
) -> dict[str, Any]:
    return {
        "event_id": event_id,
        "outage_id": outage_id or event_id,
        "parent_outage_id": parent or outage_id or event_id,
        "source": source,
        "plant_name": plant,
        "train_name": train,
        "train_no": train_no,
        "grain": "train" if train else "plant",
        "train_basis": basis or ("source" if train else "none"),
        "is_plant_wide": plant_wide,
        "country": country,
        "asset_level": "train" if train else "plant",
        "outage_type": outage_type,
        "start_date": start,
        "end_date": end,
        "duration_days": None if end is None else (end - start).days + 1,
        "is_open_ended": open_ended,
        "date_precision": precision,
        "comment_start_date": comment_start,
        "comment_end_date": comment_end,
        "offline_capacity_mmtpa": offline,
        "total_capacity_mmtpa": None,
        "lost_volume_mt": lost,
        "confidence": "Announced",
        "comment": None,
        "attribution_note": None,
    }


def _service(rows: list[dict[str, Any]]) -> PlantOutagesService:
    return PlantOutagesService(FakeRepository(rows), clock=lambda: TODAY)  # type: ignore[arg-type]


def _overview(rows, countries=(), sources=(), types=(), start=None, end=None):
    return _service(rows).overview(set(countries), set(sources), set(types), start, end)


def d(month: int, day: int, year: int = 2026) -> dt.date:
    return dt.date(year, month, day)


def test_one_country_per_plant_whatever_the_source_calls_it() -> None:
    rows = [
        _row("a", "Sakhalin", d(1, 1), d(1, 5), country="Russia"),
        _row(
            "b",
            "Sakhalin",
            d(2, 1),
            d(2, 5),
            country="Russian Federation",
            source="PLATTS",
        ),
        _row("c", "ADGAS", d(1, 1), d(1, 5), country="UAE"),
        _row(
            "d",
            "ADGAS",
            d(2, 1),
            d(2, 5),
            country="United Arab Emirates",
            source="KPLER",
        ),
        _row("e", "Yemen LNG", d(1, 1), d(1, 5), country=None, source="PLATTS"),
        _row("f", "Mystery LNG", d(1, 1), d(1, 5), country=None, source="PLATTS"),
    ]

    out = _overview(rows)

    countries = {p.plant: p.country for p in out.plants}
    assert countries == {
        "Sakhalin": "Russia",
        "ADGAS": "United Arab Emirates",
        "Yemen LNG": "Yemen",
        "Mystery LNG": "Unknown",
    }
    assert [c.name for c in out.facets.countries] == [
        "Russia",
        "United Arab Emirates",
        "Unknown",
        "Yemen",
    ]


def test_period_keeps_events_that_overlap_it() -> None:
    rows = [
        _row("before", "A", d(1, 1), d(1, 31)),
        _row("inside", "A", d(3, 10), d(3, 12)),
        _row("spans", "A", d(2, 20), d(4, 10)),
        _row("after", "A", d(6, 1), d(6, 5)),
        _row("running", "A", d(2, 1), None, source="KPLER", open_ended=True),
    ]

    out = _overview(rows, start=d(3, 1), end=d(3, 31))

    assert sorted(o.id for o in out.outages) == ["inside", "running", "spans"]


def test_filters_by_country_source_and_type_but_facets_stay_complete() -> None:
    rows = [
        _row("us-w", "Sabine Pass", d(1, 1), d(1, 5)),
        _row(
            "us-k",
            "Sabine Pass",
            d(1, 1),
            d(1, 5),
            source="KPLER",
            outage_type="unplanned",
        ),
        _row("au-w", "Gorgon", d(1, 1), d(1, 5), country="Australia"),
    ]

    out = _overview(
        rows, countries={"United States"}, sources={"Kpler"}, types={"unplanned"}
    )

    assert [o.id for o in out.outages] == ["us-k"]
    assert [p.plant for p in out.plants] == ["Sabine Pass"]
    assert [c.name for c in out.facets.countries] == ["Australia", "United States"]
    assert [s.name for s in out.facets.sources] == ["WoodMac", "Kpler"]


def test_active_means_under_way_today() -> None:
    rows = [
        _row("now", "A", d(12, 1), d(12, 10)),
        _row("future", "A", d(12, 20), d(12, 25)),
        _row("done", "A", d(11, 1), d(11, 30)),
        _row("no-end", "A", d(10, 1), None, source="KPLER", open_ended=True),
        _row(
            "seen-yesterday", "A", d(3, 5), d(12, 2), source="KAYRROS", open_ended=True
        ),
        _row("long-gone", "A", d(3, 5), d(10, 2), source="KAYRROS", open_ended=True),
    ]

    out = _overview(rows)

    active = {o.id: o.active for o in out.outages}
    assert active == {
        "now": True,
        "future": False,
        "done": False,
        "no-end": True,
        "seen-yesterday": True,
        "long-gone": False,
    }
    assert out.summary.plants_out_now == 1 and out.summary.active_outages == 3


def test_summary_keeps_sources_apart_and_orders_them() -> None:
    rows = [
        _row("w", "A", d(1, 1), d(1, 5), lost=2.0),
        _row(
            "k",
            "A",
            d(1, 1),
            d(1, 5),
            source="KPLER",
            outage_type="unplanned",
            lost=3.0,
        ),
        _row("k2", "B", d(1, 1), d(1, 5), source="KPLER", lost=None),
    ]

    out = _overview(rows)

    assert [
        (s.source, s.outages, s.plants, s.lost_mt) for s in out.summary.by_source
    ] == [
        ("WoodMac", 1, 1, 2.0),
        ("Kpler", 2, 2, 3.0),
    ]
    assert out.summary.planned == 2 and out.summary.unplanned == 1
    assert [p.sources for p in out.plants] == [["WoodMac", "Kpler"], ["Kpler"]]


def test_empty_table_gives_an_empty_overview() -> None:
    out = _overview([])

    assert out.outages == [] and out.plants == [] and out.facets.first_date is None


def test_sources_sharing_an_outage_id_become_one_outage_with_every_report() -> None:
    rows = [
        _row(
            "w",
            "Corpus Christi",
            d(1, 1, 2025),
            d(1, 31, 2025),
            outage_id="o1",
            train="Corpus Christi LNG Train 1",
            train_no=1,
            precision="day_from_comment",
            comment_start=d(1, 23, 2025),
            comment_end=d(1, 24, 2025),
            offline=0.6453,
        ),
        _row(
            "k",
            "Corpus Christi",
            d(1, 23, 2025),
            d(1, 23, 2025),
            outage_id="o1",
            source="KPLER",
            offline=None,
        ),
        _row(
            "y",
            "Corpus Christi",
            d(1, 25, 2025),
            d(1, 29, 2025),
            outage_id="o1",
            source="KAYRROS",
            outage_type="unplanned",
            train="Train 1",
            train_no=1,
            offline=4.5,
        ),
        _row(
            "alone",
            "Corpus Christi",
            d(3, 1, 2025),
            d(3, 31, 2025),
            precision="month",
            train="Corpus Christi LNG Train 2",
            train_no=2,
        ),
    ]

    out = _overview(rows)

    assert [o.id for o in out.outages][0] == "o1"
    shared, alone = out.outages
    assert shared.sources == ["WoodMac", "Kpler", "Kayrros"]
    assert [r.event_id for r in shared.reports] == ["w", "k", "y"]
    # Both train-level sources say Train 1; Kpler being plant-level is not a disagreement.
    assert shared.train == "T1" and shared.train_no == 1
    # The day-precision sources set the dates; the WoodMac month bucket does not widen them.
    assert shared.date_precision == "day"
    assert (shared.start, shared.end) == (d(1, 23, 2025), d(1, 29, 2025))
    # Announced planned beats satellite unplanned, but the disagreement is kept.
    assert shared.outage_type == "planned" and shared.types_disagree
    assert shared.offline_mmtpa == 4.5
    # A WoodMac month row is folded under its own run id, not its event id.
    assert alone.train == "T2" and alone.date_precision == "month" and alone.allocation
    assert out.plants[0].trains == ["T1", "T2"]
    assert out.summary.outages == 2 and out.summary.multi_source == 1
    assert [(s.source, s.outages, s.sole_outages) for s in out.summary.by_source] == [
        ("WoodMac", 2, 1),
        ("Kpler", 1, 0),
        ("Kayrros", 1, 0),
    ]


def test_woodmac_comment_dates_replace_the_month_bucket() -> None:
    rows = [
        _row(
            "w",
            "A",
            d(1, 1),
            d(1, 31),
            precision="day_from_comment",
            comment_start=d(1, 23),
            comment_end=d(1, 24),
        ),
    ]

    outage = _overview(rows).outages[0]

    assert (outage.start, outage.end, outage.duration_days) == (d(1, 23), d(1, 24), 2)
    assert outage.reports[0].start == d(1, 23)
    assert outage.reports[0].duration_days == 2


def test_parent_plant_wide_and_train_basis_come_from_the_silver_columns() -> None:
    rows = [
        _row(
            "esd",
            "A",
            d(1, 24),
            d(1, 24),
            outage_id="pw",
            parent="p1",
            plant_wide=True,
            source="KPLER",
            offline=None,
        ),
        _row(
            "k",
            "A",
            d(1, 23),
            d(1, 26),
            outage_id="t1",
            parent="p1",
            source="KPLER",
            train="A Train 1",
            train_no=1,
            basis="comment",
            offline=None,
        ),
        _row(
            "y",
            "A",
            d(1, 25),
            d(1, 29),
            outage_id="t1",
            parent="p1",
            source="KAYRROS",
            train="Train 1",
            train_no=1,
            basis="source",
        ),
        _row("n", "A", d(2, 1), d(2, 5), train="Bontang Train H"),
    ]

    outages = _overview(rows).outages

    by_id = {o.id: o for o in outages}
    assert by_id["pw"].plant_wide and by_id["pw"].train is None
    assert by_id["pw"].parent_id == "p1" == by_id["t1"].parent_id
    # The firmest basis among the train-level sources is the outage's.
    assert by_id["t1"].train == "T1" and by_id["t1"].train_basis == "source"
    assert [r.train_basis for r in by_id["t1"].reports] == ["comment", "source"]
    # A train without a number keeps the source's name as its label; alone, it is its own parent.
    assert by_id["n"].train == "Bontang Train H" and by_id["n"].parent_id == "n"


def test_train_number_follows_the_silver_rule() -> None:
    from app.features.plant_outages.service import train_number

    assert train_number("Train 1") == 1
    assert train_number("Cameron LNG T1") == 1
    assert train_number("Sabine Pass Export Train 5 Train 5") == 5
    assert train_number("Bontang Train H") is None
    assert train_number(None) is None


def test_rows_from_an_older_silver_build_still_group_and_label_trains() -> None:
    # No outage_id, parent, grain, train_no or basis, as a rebuild from an older notebook leaves them.
    row = _row("w", "A", d(1, 1), d(1, 31), train="A LNG Train 2", precision="month")
    for key in (
        "outage_id",
        "parent_outage_id",
        "grain",
        "train_basis",
        "train_no",
        "is_plant_wide",
    ):
        row[key] = None

    outage = _overview([row]).outages[0]

    assert outage.parent_id == outage.id
    assert (
        outage.train == "T2" and outage.train_no == 2 and outage.train_basis == "source"
    )


def test_source_filter_keeps_the_other_sources_reports_attached() -> None:
    rows = [
        _row("w", "A", d(1, 1), d(1, 5), outage_id="o"),
        _row("k", "A", d(1, 1), d(1, 5), outage_id="o", source="KPLER"),
        _row("w2", "A", d(2, 1), d(2, 5)),
    ]

    out = _overview(rows, sources={"Kpler"})

    assert [o.id for o in out.outages] == ["o"]
    assert out.outages[0].sources == ["WoodMac", "Kpler"]


def test_events_are_cached_between_requests() -> None:
    repo = FakeRepository([_row("a", "A", d(1, 1), d(1, 5))])
    service = PlantOutagesService(repo, clock=lambda: TODAY)  # type: ignore[arg-type]

    service.overview(set(), set(), set(), None, None)
    service.overview({"United States"}, set(), set(), None, None)

    assert repo.calls == 1


def test_bad_period_or_type_is_rejected() -> None:
    service = _service([_row("a", "A", d(1, 1), d(1, 5))])

    with pytest.raises(ValueError):
        service.overview(set(), set(), set(), d(5, 1), d(4, 1))
    with pytest.raises(ValueError):
        service.overview(set(), set(), {"sometimes"}, None, None)


def test_woodmac_month_rows_with_one_story_fold_into_one_outage() -> None:
    story = "Conflict shut the facility"
    rows = []
    # Two trains over three consecutive months, then a gap, then one more month.
    for month, last in ((3, 31), (4, 30), (5, 31), (8, 31)):
        for train in (1, 2):
            rows.append(
                _row(
                    f"w{month}{train}",
                    "Qatargas",
                    d(month, 1),
                    d(month, last),
                    train=f"Qatargas Train {train}",
                    train_no=train,
                    precision="month",
                    outage_type="unplanned",
                )
                | {"comment": story}
            )
    # A different story in the same months stays apart.
    rows.append(
        _row(
            "other",
            "Qatargas",
            d(4, 1),
            d(4, 30),
            train="Qatargas Train 3",
            train_no=3,
            precision="month",
        )
        | {"comment": "Assumed maintenance"}
    )

    outages = _overview(rows).outages

    folded = [o for o in outages if o.allocation and o.outage_type == "unplanned"]
    assert [(o.start, o.end, len(o.reports)) for o in folded] == [
        (d(3, 1), d(5, 31), 6),
        (d(8, 1), d(8, 31), 2),
    ]
    run = folded[0]
    assert run.train is None and run.trains_covered == ["T1", "T2"]
    assert run.parent_id == run.id and run.date_precision == "month"
    other = next(o for o in outages if o.outage_type == "planned")
    assert other.train == "T3" and other.allocation and len(other.reports) == 1
