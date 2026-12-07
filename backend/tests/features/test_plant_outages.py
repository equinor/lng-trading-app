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
) -> dict[str, Any]:
    return {
        "event_id": event_id,
        "source": source,
        "plant_name": plant,
        "train_name": None,
        "country": country,
        "asset_level": "plant",
        "outage_type": outage_type,
        "start_date": start,
        "end_date": end,
        "duration_days": None if end is None else (end - start).days + 1,
        "is_open_ended": open_ended,
        "date_precision": "day",
        "offline_capacity_mmtpa": 2.0,
        "total_capacity_mmtpa": None,
        "lost_volume_mt": lost,
        "confidence": "Announced",
        "comment": None,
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

    assert sorted(e.id for e in out.events) == ["inside", "running", "spans"]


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

    assert [e.id for e in out.events] == ["us-k"]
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

    active = {e.id: e.active for e in out.events}
    assert active == {
        "now": True,
        "future": False,
        "done": False,
        "no-end": True,
        "seen-yesterday": True,
        "long-gone": False,
    }
    assert out.summary.plants_out_now == 1 and out.summary.active_events == 3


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
        (s.source, s.events, s.plants, s.lost_mt) for s in out.summary.by_source
    ] == [
        ("WoodMac", 1, 1, 2.0),
        ("Kpler", 2, 2, 3.0),
    ]
    assert out.summary.planned == 2 and out.summary.unplanned == 1
    assert [p.sources for p in out.plants] == [["WoodMac", "Kpler"], ["Kpler"]]


def test_empty_table_gives_an_empty_overview() -> None:
    out = _overview([])

    assert out.events == [] and out.plants == [] and out.facets.first_date is None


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
