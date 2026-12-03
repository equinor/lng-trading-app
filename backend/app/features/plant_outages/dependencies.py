from __future__ import annotations

from functools import lru_cache
from typing import Annotated

from fastapi import Depends

from app.features.plant_outages.repository import PlantOutagesRepository
from app.features.plant_outages.service import PlantOutagesService


@lru_cache
def get_plant_outages_service() -> PlantOutagesService:
    return PlantOutagesService(PlantOutagesRepository())


PlantOutagesServiceDep = Annotated[
    PlantOutagesService, Depends(get_plant_outages_service)
]
