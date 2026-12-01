from __future__ import annotations

import datetime as dt
from collections import defaultdict
from dataclasses import dataclass

from app.core.cache import TTLCache
from app.features.powerline_monitoring.repository import PowerlineMonitoringRepository
from app.features.powerline_monitoring.schemas import (
    FacilitySeries,
    HourRow,
    OverviewResponse,
    ReadingPoint,
)

# Readings arrive hourly, so a few minutes of caching keeps the page fresh without a query per view.
_TTL = 300.0
MAX_DAYS = 31


@dataclass(frozen=True)
class _Reading:
    facility: str
    ts: dt.datetime
    value: float


def _utc(value: dt.datetime) -> dt.datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=dt.timezone.utc)
    return value.astimezone(dt.timezone.utc)


def _mean(values: list[float]) -> float | None:
    return round(sum(values) / len(values), 4) if values else None


class PowerlineMonitoringService:
    def __init__(self, repo: PowerlineMonitoringRepository) -> None:
        self._repo = repo
        self._readings: TTLCache[list[_Reading]] = TTLCache(_TTL)

    def overview(self, days: int) -> OverviewResponse:
        """The last `days` UTC dates of readings per facility, ending on the newest date in the data.

        The window follows the data rather than today's date, so a stalled feed still shows its
        last readings instead of an empty page.
        """
        if not 1 <= days <= MAX_DAYS:
            raise ValueError(f"days must be between 1 and {MAX_DAYS}")
        readings = self._readings.get_or_load(self._load)
        if not readings:
            return OverviewResponse(days=days, latest=None, facilities=[])

        newest = max(r.ts for r in readings)
        first = newest.date() - dt.timedelta(days=days - 1)
        dates = [first + dt.timedelta(days=offset) for offset in range(days)]
        window = [r for r in readings if r.ts.date() >= first]

        by_facility: dict[str, list[_Reading]] = defaultdict(list)
        for reading in window:
            by_facility[reading.facility].append(reading)
        return OverviewResponse(
            days=days,
            latest=newest,
            facilities=[
                self._series(name, sorted(rows, key=lambda r: r.ts), dates)
                for name, rows in sorted(by_facility.items())
            ],
        )

    def _load(self) -> list[_Reading]:
        return [
            _Reading(str(row["facility"]), _utc(row["hour_ts"]), float(row["value"]))
            for row in self._repo.readings()
        ]

    @staticmethod
    def _series(
        facility: str, rows: list[_Reading], dates: list[dt.date]
    ) -> FacilitySeries:
        cells: dict[tuple[int, dt.date], float] = {}
        for row in rows:
            cells[(row.ts.hour, row.ts.date())] = row.value

        hours = []
        for hour in range(24):
            values = [cells.get((hour, date)) for date in dates]
            present = [v for v in values if v is not None]
            hours.append(
                HourRow(
                    hour=hour,
                    values=[None if v is None else round(v, 4) for v in values],
                    average=_mean(present),
                )
            )
        date_averages = [
            _mean([cells[(h, date)] for h in range(24) if (h, date) in cells])
            for date in dates
        ]
        return FacilitySeries(
            facility=facility,
            average=_mean([r.value for r in rows]) or 0.0,
            points=[ReadingPoint(ts=r.ts, value=round(r.value, 4)) for r in rows],
            dates=dates,
            date_averages=date_averages,
            hours=hours,
        )
