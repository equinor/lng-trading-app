import datetime as dt
from typing import Any

import pytest

from app.features.powerline_monitoring.service import PowerlineMonitoringService

UTC = dt.timezone.utc


class FakeRepository:
    def __init__(self, rows: list[dict[str, Any]]) -> None:
        self.rows = rows
        self.calls = 0

    def readings(self) -> list[dict[str, Any]]:
        self.calls += 1
        return self.rows


def _row(facility: str, day: int, hour: int, value: float) -> dict[str, Any]:
    return {
        "facility": facility,
        "hour_ts": dt.datetime(2026, 11, day, hour, tzinfo=UTC),
        "value": value,
    }


def _service(rows: list[dict[str, Any]]) -> PowerlineMonitoringService:
    return PowerlineMonitoringService(FakeRepository(rows))  # type: ignore[arg-type]


def test_window_ends_on_the_newest_date_in_the_data() -> None:
    rows = [_row("Elba", day, 0, 10.0 + day) for day in range(20, 31)]

    out = _service(rows).overview(3)

    assert out.latest == dt.datetime(2026, 11, 30, 0, tzinfo=UTC)
    series = out.facilities[0]
    assert series.dates == [dt.date(2026, 11, d) for d in (28, 29, 30)]
    assert [p.value for p in series.points] == [38.0, 39.0, 40.0]
    assert series.average == 39.0


def test_hour_table_has_a_cell_per_hour_and_date_with_averages() -> None:
    rows = [
        _row("Elba", 29, 0, 12.0),
        _row("Elba", 30, 0, 14.0),
        _row("Elba", 30, 5, 10.0),
    ]

    series = _service(rows).overview(2).facilities[0]

    assert len(series.hours) == 24
    assert series.hours[0].values == [12.0, 14.0] and series.hours[0].average == 13.0
    # Hour 5 exists only on the second date; the first date's cell stays empty.
    assert series.hours[5].values == [None, 10.0] and series.hours[5].average == 10.0
    assert series.hours[6].values == [None, None] and series.hours[6].average is None
    assert series.date_averages == [12.0, 12.0]
    assert series.average == pytest.approx(12.0)


def test_facilities_are_separate_and_sorted() -> None:
    rows = [_row("Freeport", 30, 1, 26.0), _row("Elba", 30, 1, 12.0)]

    out = _service(rows).overview(1)

    assert [f.facility for f in out.facilities] == ["Elba", "Freeport"]
    assert [f.average for f in out.facilities] == [12.0, 26.0]


def test_naive_timestamps_are_read_as_utc() -> None:
    rows = [{"facility": "Elba", "hour_ts": dt.datetime(2026, 11, 30, 4), "value": 1.0}]

    series = _service(rows).overview(1).facilities[0]

    assert series.points[0].ts == dt.datetime(2026, 11, 30, 4, tzinfo=UTC)
    assert series.hours[4].values == [1.0]


def test_no_readings_gives_an_empty_overview() -> None:
    out = _service([]).overview(7)

    assert out.latest is None and out.facilities == []


def test_readings_are_cached_between_requests() -> None:
    repo = FakeRepository([_row("Elba", 30, 0, 1.0)])
    service = PowerlineMonitoringService(repo)  # type: ignore[arg-type]

    service.overview(7)
    service.overview(14)

    assert repo.calls == 1


@pytest.mark.parametrize("days", [0, 32])
def test_days_must_be_in_range(days: int) -> None:
    with pytest.raises(ValueError):
        _service([_row("Elba", 30, 0, 1.0)]).overview(days)
