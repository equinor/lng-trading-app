from __future__ import annotations

from functools import lru_cache
from typing import Annotated

from fastapi import Depends

from app.features.pipeline_notices.repository import PipelineNoticesRepository
from app.features.pipeline_notices.service import PipelineNoticesService


@lru_cache
def get_pipeline_notices_service() -> PipelineNoticesService:
    return PipelineNoticesService(PipelineNoticesRepository())


PipelineNoticesServiceDep = Annotated[
    PipelineNoticesService, Depends(get_pipeline_notices_service)
]
