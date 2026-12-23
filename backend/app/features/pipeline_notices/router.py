from __future__ import annotations

from fastapi import APIRouter, Depends

from app.api.dependencies import require_reader
from app.features.pipeline_notices.dependencies import PipelineNoticesServiceDep
from app.features.pipeline_notices.schemas import NoticesResponse

router = APIRouter(dependencies=[Depends(require_reader)])


@router.get("/overview", response_model=NoticesResponse)
def get_overview(service: PipelineNoticesServiceDep) -> NoticesResponse:
    """Every LNG-relevant pipeline notice at its latest version, with its posting history.

    The set is small, so filtering by plant, scope or period is left to the page.
    """
    return service.overview()
