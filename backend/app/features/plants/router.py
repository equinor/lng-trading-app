from __future__ import annotations

from dataclasses import asdict

from fastapi import APIRouter, Depends

from app.api.dependencies import require_reader
from app.features.plants.registry import PLANTS
from app.features.plants.schemas import PlantEntry, RegistryResponse

router = APIRouter(dependencies=[Depends(require_reader)])


@router.get("/registry", response_model=RegistryResponse)
def get_registry() -> RegistryResponse:
    """Every plant with the name each data source uses for it, so pages can match sources up."""
    return RegistryResponse(plants=[PlantEntry(**asdict(plant)) for plant in PLANTS])
