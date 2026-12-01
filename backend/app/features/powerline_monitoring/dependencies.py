from __future__ import annotations

from functools import lru_cache
from typing import Annotated

from fastapi import Depends

from app.features.powerline_monitoring.repository import PowerlineMonitoringRepository
from app.features.powerline_monitoring.service import PowerlineMonitoringService


@lru_cache
def get_powerline_monitoring_service() -> PowerlineMonitoringService:
    return PowerlineMonitoringService(PowerlineMonitoringRepository())


PowerlineMonitoringServiceDep = Annotated[
    PowerlineMonitoringService, Depends(get_powerline_monitoring_service)
]
