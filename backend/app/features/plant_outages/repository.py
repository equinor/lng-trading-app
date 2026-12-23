from __future__ import annotations

import logging
from typing import Any

from app.core.config import settings
from app.core.databricks import fetch_all

logger = logging.getLogger(__name__)

_REQUIRED = (
    "event_id",
    "source",
    "plant_name",
    "train_name",
    "country",
    "asset_level",
    "outage_type",
    "start_date",
    "end_date",
    "duration_days",
    "is_open_ended",
    "date_precision",
    "offline_capacity_mmtpa",
    "total_capacity_mmtpa",
    "lost_volume_mt",
    "confidence",
    "comment",
)
# Added by later versions of the silver build. A rebuild from an older notebook drops them, so
# they are read as NULL when missing rather than failing the page.
_OPTIONAL = (
    "outage_id",
    "parent_outage_id",
    "grain",
    "train_basis",
    "is_plant_wide",
    "sub_plant",
    "train_no",
    "comment_start_date",
    "comment_end_date",
    "attribution_note",
    "types_reported",
    "version_ts",
)


class PlantOutagesRepository:
    """SQL access to the LNG outage events table."""

    def events(self) -> list[dict[str, Any]]:
        """The latest version of every outage event that names a plant and has a start date.

        The table is a few thousand rows, so one snapshot serves every filter combination.
        """
        present = self._columns()
        missing = [name for name in _OPTIONAL if name not in present]
        if missing:
            logger.warning(
                "%s lacks %s; the silver build is behind the app",
                settings.PLANT_OUTAGES_TABLE,
                ", ".join(missing),
            )
        selected = ", ".join(
            [*_REQUIRED]
            + [name if name in present else f"NULL AS {name}" for name in _OPTIONAL]
        )
        return fetch_all(f"""
            SELECT {selected}
            FROM {settings.PLANT_OUTAGES_TABLE}
            WHERE is_latest_version AND plant_name IS NOT NULL AND start_date IS NOT NULL
        """)

    @staticmethod
    def _columns() -> set[str]:
        rows = fetch_all(f"DESCRIBE {settings.PLANT_OUTAGES_TABLE}")
        return {
            str(row["col_name"])
            for row in rows
            if row.get("col_name") and not str(row["col_name"]).startswith("#")
        }
