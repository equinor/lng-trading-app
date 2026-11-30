from __future__ import annotations

from fastapi import APIRouter, Depends, Query

from app.api.dependencies import require_reader
from app.features.powerline_monitoring.dependencies import (
    PowerlineMonitoringServiceDep,
)
from app.features.powerline_monitoring.schemas import OverviewResponse
from app.features.powerline_monitoring.service import MAX_DAYS

router = APIRouter(dependencies=[Depends(require_reader)])


@router.get("/overview", response_model=OverviewResponse)
def get_overview(
    service: PowerlineMonitoringServiceDep,
    days: int = Query(7, ge=1, le=MAX_DAYS),
) -> OverviewResponse:
    """Hourly magnetic field readings per facility for the last `days` UTC dates of data.

    Each facility has its readings as a time series, an hour by date table with averages, and the
    average over the whole window.
    """
    return service.overview(days)
