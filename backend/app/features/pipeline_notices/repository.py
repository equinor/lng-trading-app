from __future__ import annotations

from typing import Any

from app.core.config import settings
from app.core.databricks import fetch_all


class PipelineNoticesRepository:
    """SQL access to the LNG-relevant pipeline notice events (one row per notice version and plant)."""

    def latest_notices(self) -> list[dict[str, Any]]:
        """The latest version of every relevant notice chain, per plant.

        Only a few hundred chains are relevant since the start of the data, so one snapshot serves
        every filter combination.
        """
        return fetch_all(f"""
            SELECT plant, pipelineId, pipelineShortName, pipelineName, point_name, noticeId,
                   chain_id, chain_size, posted_at, noticeType, subject, impact_scope, event_type,
                   status, start_date, end_date, end_date_source, capacity_bcfd, capacity_kind,
                   summary, is_open, is_active_today
            FROM {settings.PIPELINE_NOTICE_EVENTS_TABLE}
            WHERE is_relevant AND is_latest_in_chain AND plant IS NOT NULL
        """)

    def postings(self) -> list[dict[str, Any]]:
        """Every version of the chains above: when it was posted and the dates it gave.

        Versions are the same for every plant a notice names, so they are taken once per chain.
        """
        table = settings.PIPELINE_NOTICE_EVENTS_TABLE
        return fetch_all(f"""
            SELECT DISTINCT e.chain_id, e.posted_at, e.start_date, e.end_date
            FROM {table} e
            WHERE e.chain_id IN (
                SELECT chain_id FROM {table} WHERE is_relevant AND is_latest_in_chain
            )
        """)
