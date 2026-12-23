"""The LNG plants the app knows, with the name each data source uses for them.

Every source spells plants its own way ("Sabine Pass" in the outage events, "Sabine Pass LNG" in
the feedgas and pipeline notice tables, three separate cameras in the flare monitor), so pages
that bring sources together map them through this registry rather than comparing names. Add a
plant or an alias here and every page that uses the registry picks it up.
"""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass(frozen=True)
class Plant:
    id: str
    name: str
    country: str
    # `plant_name` in the LNG outage events table.
    outage_names: tuple[str, ...] = ()
    # `plant` in the pipeline notice events and location map.
    notice_plants: tuple[str, ...] = ()
    # `plant` in the feedgas (pipeline nominations) gold table.
    nomination_plants: tuple[str, ...] = ()
    # `facility` in the Genscape powerline monitoring table.
    powerline_facilities: tuple[str, ...] = ()
    # WoodMac camera ids in the flare monitor (several per plant: one per train group).
    flare_camera_ids: tuple[str, ...] = field(default_factory=tuple)


PLANTS: tuple[Plant, ...] = (
    Plant(
        id="sabine_pass",
        name="Sabine Pass",
        country="United States",
        outage_names=("Sabine Pass",),
        notice_plants=("Sabine Pass LNG",),
        nomination_plants=("Sabine Pass LNG",),
        flare_camera_ids=("858", "703", "1211"),
    ),
    Plant(
        id="cameron",
        name="Cameron",
        country="United States",
        outage_names=("Cameron LNG",),
        notice_plants=("Cameron LNG",),
        nomination_plants=("Cameron LNG",),
        flare_camera_ids=("1186", "1209"),
    ),
    Plant(
        id="corpus_christi",
        name="Corpus Christi",
        country="United States",
        outage_names=("Corpus Christi",),
        notice_plants=("Corpus Christi LNG",),
        nomination_plants=("Corpus Christi LNG",),
        flare_camera_ids=("1222", "1575", "1576"),
    ),
    Plant(
        id="freeport",
        name="Freeport",
        country="United States",
        outage_names=("Freeport LNG",),
        notice_plants=("Freeport LNG",),
        nomination_plants=("Freeport LNG",),
        powerline_facilities=("Freeport",),
    ),
    Plant(
        id="cove_point",
        name="Cove Point",
        country="United States",
        outage_names=("Cove Point",),
        nomination_plants=("Cove Point LNG",),
        flare_camera_ids=("1093",),
    ),
    Plant(
        id="elba_island",
        name="Elba Island",
        country="United States",
        outage_names=("Elba Island",),
        notice_plants=("Elba Island LNG",),
        nomination_plants=("Elba Island LNG",),
        powerline_facilities=("Elba",),
    ),
    Plant(
        id="golden_pass",
        name="Golden Pass",
        country="United States",
        outage_names=("Golden Pass",),
        notice_plants=("Golden Pass LNG",),
        nomination_plants=("Golden Pass LNG",),
        flare_camera_ids=("1597",),
    ),
    Plant(
        id="calcasieu_pass",
        name="Calcasieu Pass",
        country="United States",
        outage_names=("Calcasieu Pass",),
        notice_plants=("Calcasieu Pass LNG",),
        nomination_plants=("Calcasieu Pass LNG",),
    ),
    Plant(
        id="plaquemines",
        name="Plaquemines",
        country="United States",
        outage_names=("Plaquemines",),
        notice_plants=("Plaquemines LNG",),
        nomination_plants=("Plaquemines LNG",),
    ),
    Plant(
        id="port_arthur",
        name="Port Arthur",
        country="United States",
        nomination_plants=("Port Arthur LNG",),
    ),
    Plant(
        id="lng_canada",
        name="LNG Canada",
        country="Canada",
        outage_names=("LNG Canada", "LNG Canada Phase 1"),
        notice_plants=("LNG Canada",),
        nomination_plants=("LNG Canada",),
        flare_camera_ids=("1571", "1651", "1577"),
    ),
    Plant(
        id="costa_azul",
        name="Costa Azul",
        country="Mexico",
        notice_plants=("Costa Azul LNG",),
        nomination_plants=("Costa Azul LNG",),
    ),
    Plant(
        id="altamira",
        name="Altamira FLNG",
        country="Mexico",
        outage_names=("Altamira FLNG", "NFE Altamira FLNG 1"),
    ),
)


def _index(attribute: str) -> dict[str, Plant]:
    index: dict[str, Plant] = {}
    for plant in PLANTS:
        for alias in getattr(plant, attribute):
            if alias in index:
                raise ValueError(f"{alias!r} is listed for two plants in {attribute}")
            index[alias] = plant
    return index


BY_OUTAGE_NAME = _index("outage_names")
BY_NOTICE_PLANT = _index("notice_plants")
BY_NOMINATION_PLANT = _index("nomination_plants")
BY_POWERLINE_FACILITY = _index("powerline_facilities")
BY_FLARE_CAMERA = _index("flare_camera_ids")
