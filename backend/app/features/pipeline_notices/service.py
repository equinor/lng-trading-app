from __future__ import annotations

import datetime as dt
import math
from collections import defaultdict
from typing import Any

from app.core.cache import TTLCache
from app.features.pipeline_notices.repository import PipelineNoticesRepository
from app.features.pipeline_notices.schemas import Notice, NoticePosting, NoticesResponse

# Notices arrive through the day, but the silver table is rebuilt in batches.
_TTL = 900.0


def _number(value: Any) -> float | None:
    if value is None:
        return None
    number = float(value)
    return None if math.isnan(number) else number


def _utc(value: Any) -> dt.datetime:
    if isinstance(value, dt.datetime):
        return value if value.tzinfo else value.replace(tzinfo=dt.timezone.utc)
    return dt.datetime.fromisoformat(str(value)).replace(tzinfo=dt.timezone.utc)


class PipelineNoticesService:
    def __init__(self, repo: PipelineNoticesRepository) -> None:
        self._repo = repo
        self._cache: TTLCache[NoticesResponse] = TTLCache(_TTL)

    def overview(self) -> NoticesResponse:
        """Every relevant notice at its latest version, with the posting history behind it."""
        return self._cache.get_or_load(self._load)

    def _load(self) -> NoticesResponse:
        postings: dict[str, list[NoticePosting]] = defaultdict(list)
        for row in self._repo.postings():
            postings[str(row["chain_id"])].append(
                NoticePosting(
                    posted_at=_utc(row["posted_at"]),
                    start=row.get("start_date"),
                    end=row.get("end_date"),
                )
            )
        for history in postings.values():
            history.sort(key=lambda p: p.posted_at)

        notices: list[Notice] = []
        for row in self._repo.latest_notices():
            chain = str(row["chain_id"])
            posted = _utc(row["posted_at"])
            history = postings.get(chain) or [
                NoticePosting(
                    posted_at=posted,
                    start=row.get("start_date"),
                    end=row.get("end_date"),
                )
            ]
            notices.append(
                Notice(
                    id=chain,
                    notice_id=str(row["noticeId"]),
                    plant=str(row["plant"]),
                    pipeline=str(
                        row.get("pipelineShortName") or row.get("pipelineId") or ""
                    ),
                    pipeline_name=row.get("pipelineName") or None,
                    point=row.get("point_name") or None,
                    posted_at=posted,
                    first_posted_at=history[0].posted_at,
                    revisions=max(len(history) - 1, 0),
                    notice_type=row.get("noticeType") or None,
                    subject=row.get("subject") or None,
                    impact_scope=str(row.get("impact_scope") or "none"),
                    event_type=row.get("event_type") or None,
                    status=row.get("status") or None,
                    start=row.get("start_date"),
                    end=row.get("end_date"),
                    end_date_source=row.get("end_date_source") or None,
                    capacity_bcfd=_number(row.get("capacity_bcfd")),
                    capacity_kind=row.get("capacity_kind") or None,
                    summary=row.get("summary") or None,
                    is_open=bool(row.get("is_open")),
                    is_active_today=bool(row.get("is_active_today")),
                    postings=history,
                )
            )
        notices.sort(key=lambda n: (n.plant, n.start or dt.date.min, n.posted_at))
        return NoticesResponse(
            notices=notices,
            plants=sorted({n.plant for n in notices}),
            pipelines=sorted({n.pipeline for n in notices}),
        )
