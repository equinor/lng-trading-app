from __future__ import annotations

from typing import Any

from app.core.config import settings
from app.core.databricks import fetch_all


class PlantOutagesRepository:
    """SQL access to the LNG outage events table."""

    def events(self) -> list[dict[str, Any]]:
        """The latest version of every outage event that names a plant and has a start date.

        The table is a few thousand rows, so one snapshot serves every filter combination.
        """
        return fetch_all(f"""
            SELECT event_id, source, plant_name, train_name, country, asset_level, outage_type,
                   start_date, end_date, duration_days, is_open_ended, date_precision,
                   offline_capacity_mmtpa, total_capacity_mmtpa, lost_volume_mt, confidence,
                   comment
            FROM {settings.PLANT_OUTAGES_TABLE}
            WHERE is_latest_version AND plant_name IS NOT NULL AND start_date IS NOT NULL
        """)
