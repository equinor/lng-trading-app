from __future__ import annotations

import datetime as dt

from fastapi import APIRouter, Depends, HTTPException

from app.api.dependencies import require_reader
from app.features.plant_outages.dependencies import PlantOutagesServiceDep
from app.features.plant_outages.schemas import OverviewResponse

router = APIRouter(dependencies=[Depends(require_reader)])

# Country names can contain commas, so lists are joined with "|", which they never contain.
_LIST_SEPARATOR = "|"


def _parse_list(value: str | None) -> set[str]:
    return {
        part.strip() for part in (value or "").split(_LIST_SEPARATOR) if part.strip()
    }


def _parse_date(value: str | None, name: str) -> dt.date | None:
    if not value:
        return None
    try:
        return dt.date.fromisoformat(value)
    except ValueError as exc:
        raise HTTPException(
            status_code=422, detail=f"{name} must be YYYY-MM-DD"
        ) from exc


@router.get("/overview", response_model=OverviewResponse)
def get_overview(
    service: PlantOutagesServiceDep,
    countries: str | None = None,
    sources: str | None = None,
    types: str | None = None,
    start: str | None = None,
    end: str | None = None,
) -> OverviewResponse:
    """Outage events grouped by plant, with the lists the filters are built from.

    `countries`, `sources` (WoodMac, Kpler, Platts, Kayrros) and `types` (planned, unplanned) are
    "|" separated lists, and empty means all of them. `start` and `end` (YYYY-MM-DD) keep the
    events that overlap that period; leave them out for every date.
    """
    try:
        return service.overview(
            _parse_list(countries),
            _parse_list(sources),
            {value.lower() for value in _parse_list(types)},
            _parse_date(start, "start"),
            _parse_date(end, "end"),
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
