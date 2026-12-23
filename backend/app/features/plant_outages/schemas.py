from __future__ import annotations

import datetime as dt

from pydantic import BaseModel


class SourceReport(BaseModel):
    """One source's account of an outage: the row as the source gave it."""

    event_id: str
    source: str  # WoodMac, Kpler, Platts or Kayrros
    train: str | None  # the train as this source names it
    # "source" when the source names the train, "comment" or "comment_split" when read from
    # its comment, "inferred" from a partial capacity figure, "none" for a plant-level row
    train_basis: str | None
    outage_type: str  # "planned" or "unplanned"
    start: dt.date
    end: dt.date | None
    open_ended: bool
    date_precision: str | None  # "day", "day_from_comment" or "month"
    duration_days: int | None
    offline_mmtpa: float | None
    total_mmtpa: float | None
    lost_mt: float | None  # lost volume of the whole event, not just the days in view
    confidence: str | None
    comment: str | None
    attribution_note: str | None  # how the silver step attributed a WoodMac plant total


class Outage(BaseModel):
    """One outage, whichever sources report it, with the dates they agree on best."""

    id: str
    # Outages at one plant whose dates touch share a parent; a lone outage is its own parent.
    parent_id: str
    plant: str
    country: str
    train_no: int | None
    # "T2", a source's own name when it has no number, or None for a plant-level outage
    train: str | None
    # Best basis among the sources for the train: source, comment, comment_split or inferred
    train_basis: str | None
    # Trains a plant-level outage names when it covers several (a WoodMac allocation)
    trains_covered: list[str]
    # The whole plant was off (ESD test, site-wide shutdown), as opposed to part of it
    plant_wide: bool
    # A run of WoodMac month-only figures folded into one outage: a capacity-loss allocation,
    # not an observed event
    allocation: bool
    outage_type: str  # planned when any source announced it as planned
    types_disagree: bool
    start: dt.date
    end: dt.date | None  # None when the best-dated sources give no end
    open_ended: bool
    active: bool  # under way today
    date_precision: str  # best among the sources: "day", "day_from_comment" or "month"
    duration_days: int | None
    offline_mmtpa: float | None  # largest figure any source gives
    sources: list[str]  # in the order the page lists them
    reports: list[SourceReport]


class PlantRow(BaseModel):
    plant: str
    country: str
    outages: int
    active_outages: int
    sources: list[str]
    trains: list[
        str
    ]  # train labels with outages in view, in order; empty when all plant-wide


class CountryFacet(BaseModel):
    name: str
    plants: int
    outages: int


class SourceFacet(BaseModel):
    name: str
    outages: int


class Facets(BaseModel):
    """What can be chosen, counted over all outages so the lists do not change with the filters."""

    countries: list[CountryFacet]
    sources: list[SourceFacet]
    first_date: dt.date | None
    last_date: dt.date | None


class SourceSummary(BaseModel):
    source: str
    outages: int  # outages this source reports
    sole_outages: int  # of which no other source reports
    plants: int
    active_outages: int
    lost_mt: float


class Summary(BaseModel):
    plants: int  # plants with at least one outage in view
    plants_out_now: int
    outages: int
    active_outages: int
    planned: int
    unplanned: int
    multi_source: int  # outages reported by more than one source
    by_source: list[SourceSummary]


class OverviewResponse(BaseModel):
    today: dt.date
    start: dt.date | None
    end: dt.date | None
    facets: Facets
    plants: list[PlantRow]
    outages: list[Outage]
    summary: Summary
