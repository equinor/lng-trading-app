from __future__ import annotations

from pydantic import BaseModel


class PlantEntry(BaseModel):
    id: str
    name: str
    country: str
    outage_names: list[str]
    notice_plants: list[str]
    nomination_plants: list[str]
    powerline_facilities: list[str]
    flare_camera_ids: list[str]


class RegistryResponse(BaseModel):
    plants: list[PlantEntry]
