from __future__ import annotations

import datetime as dt

from pydantic import BaseModel


class NoticePosting(BaseModel):
    """One version of a notice: when the pipeline posted it and the dates it gave then."""

    posted_at: dt.datetime
    start: dt.date | None
    end: dt.date | None


class Notice(BaseModel):
    # The chain id: one notice through all its revisions.
    id: str
    notice_id: str
    # The plant as the notice location map names it; the registry maps it to other sources.
    plant: str
    pipeline: str
    pipeline_name: str | None
    point: str | None
    # When the latest version was posted, and when the first one was.
    posted_at: dt.datetime
    first_posted_at: dt.datetime
    revisions: int  # versions after the first
    notice_type: str | None
    subject: str | None
    # lng_delivery_point, upstream_path, system_wide, none or link_only_unknown
    impact_scope: str
    # planned_maintenance, capacity_restriction, unplanned_outage, force_majeure, ofo,
    # restriction_lifted, cancelled or other
    event_type: str | None
    status: str | None
    # The period the latest version is for. None when the notice gives no dates.
    start: dt.date | None
    end: dt.date | None
    end_date_source: str | None  # notice_text, api_endDate or open_ended
    capacity_bcfd: float | None
    capacity_kind: str | None
    summary: str | None
    is_open: bool
    is_active_today: bool
    postings: list[NoticePosting]  # oldest first


class NoticesResponse(BaseModel):
    notices: list[Notice]
    plants: list[str]  # notice plant names with at least one notice
    pipelines: list[str]
