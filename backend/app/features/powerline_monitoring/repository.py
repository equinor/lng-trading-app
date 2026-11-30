from __future__ import annotations

from typing import Any

from app.core.config import settings
from app.core.databricks import fetch_all


class PowerlineMonitoringRepository:
    """SQL access to the hourly powerline magnetic field readings."""

    def readings(self) -> list[dict[str, Any]]:
        """Every reading: the table keeps a couple of weeks, so one snapshot serves any window."""
        return fetch_all(f"""
            SELECT facility, dateHour AS hour_ts, magField AS value
            FROM {settings.POWERLINE_MONITORING_TABLE}
            WHERE facility IS NOT NULL AND dateHour IS NOT NULL AND magField IS NOT NULL
        """)
