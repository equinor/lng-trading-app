from __future__ import annotations

import datetime as dt

from pydantic import BaseModel


class OutageEvent(BaseModel):
    id: str
    plant: str
    train: str | None  # set for events reported per train
    country: str
    source: str  # WoodMac, Kpler, Platts or Kayrros
    level: str  # "plant" or "train"
    outage_type: str  # "planned" or "unplanned"
    start: dt.date
    end: dt.date | None  # None when the source gives no end date
    open_ended: bool
    active: bool  # under way today
    date_precision: str | None  # "day" or "month"
    duration_days: int | None
    offline_mmtpa: float | None
    total_mmtpa: float | None
    lost_mt: float | None  # lost volume of the whole event, not just the days in view
    confidence: str | None
    comment: str | None


class PlantRow(BaseModel):
    plant: str
    country: str
    events: int
    active_events: int
    sources: list[str]  # in the order the timeline draws them


class CountryFacet(BaseModel):
    name: str
    plants: int
    events: int


class SourceFacet(BaseModel):
    name: str
    events: int


class Facets(BaseModel):
    """What can be chosen, counted over all events so the lists do not change with the filters."""

    countries: list[CountryFacet]
    sources: list[SourceFacet]
    first_date: dt.date | None
    last_date: dt.date | None


class SourceSummary(BaseModel):
    source: str
    events: int
    plants: int
    active_events: int
    lost_mt: float


class Summary(BaseModel):
    plants: int  # plants with at least one event in view
    plants_out_now: int
    events: int
    active_events: int
    planned: int
    unplanned: int
    by_source: list[SourceSummary]


class OverviewResponse(BaseModel):
    today: dt.date
    start: dt.date | None
    end: dt.date | None
    facets: Facets
    plants: list[PlantRow]
    events: list[OutageEvent]
    summary: Summary
