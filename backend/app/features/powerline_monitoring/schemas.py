from __future__ import annotations

import datetime as dt

from pydantic import BaseModel


class ReadingPoint(BaseModel):
    ts: dt.datetime  # start of the UTC hour
    value: float


class HourRow(BaseModel):
    hour: int  # UTC hour of day, 0 to 23
    values: list[float | None]  # one per date, None where no reading exists
    average: float | None


class FacilitySeries(BaseModel):
    facility: str
    average: float  # mean of every reading in the window
    points: list[ReadingPoint]  # oldest first
    dates: list[dt.date]  # the columns of the hour table, oldest first
    date_averages: list[float | None]  # one per date
    hours: list[HourRow]  # always 24 rows


class OverviewResponse(BaseModel):
    days: int
    latest: dt.datetime | None  # the newest hour with a reading
    facilities: list[FacilitySeries]
