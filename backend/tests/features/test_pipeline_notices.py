import datetime as dt
from typing import Any

from app.features.pipeline_notices.service import PipelineNoticesService
from app.features.plants.registry import (
    BY_NOTICE_PLANT,
    BY_OUTAGE_NAME,
    PLANTS,
)

UTC = dt.timezone.utc


def test_registry_aliases_are_unique_and_resolve_to_one_plant():
    assert len({plant.id for plant in PLANTS}) == len(PLANTS)
    # The notice and outage tables spell Sabine Pass differently; both land on the same plant.
    assert BY_NOTICE_PLANT["Sabine Pass LNG"] is BY_OUTAGE_NAME["Sabine Pass"]
    # One plant can carry several outage names (phases reported separately).
    assert BY_OUTAGE_NAME["LNG Canada Phase 1"].id == "lng_canada"


class FakeRepository:
    def __init__(self, latest: list[dict[str, Any]], postings: list[dict[str, Any]]):
        self._latest = latest
        self._postings = postings

    def latest_notices(self):
        return self._latest

    def postings(self):
        return self._postings


def _latest(
    chain: str, plant: str, posted: dt.datetime, **extra: Any
) -> dict[str, Any]:
    row = {
        "plant": plant,
        "pipelineId": "29",
        "pipelineShortName": "TETCO",
        "pipelineName": "Texas Eastern",
        "point_name": "STRATTON RIDGE",
        "noticeId": "1",
        "chain_id": chain,
        "chain_size": 1,
        "posted_at": posted,
        "noticeType": "Maintenance Operational Flow",
        "subject": "Pigging",
        "impact_scope": "lng_delivery_point",
        "event_type": "planned_maintenance",
        "status": "announced",
        "start_date": dt.date(2026, 2, 10),
        "end_date": dt.date(2026, 2, 14),
        "end_date_source": "notice_text",
        "capacity_bcfd": 0.5,
        "capacity_kind": "reduction",
        "summary": "Tool runs limit capacity.",
        "is_open": True,
        "is_active_today": False,
    }
    row.update(extra)
    return row


def test_postings_are_attached_oldest_first_and_counted_as_revisions():
    first = dt.datetime(2026, 1, 3, 12, tzinfo=UTC)
    second = dt.datetime(2026, 1, 20, 9, tzinfo=UTC)
    service = PipelineNoticesService(
        FakeRepository(
            latest=[_latest("29-1", "Freeport LNG", second)],
            postings=[
                {
                    "chain_id": "29-1",
                    "posted_at": second,
                    "start_date": dt.date(2026, 2, 10),
                    "end_date": dt.date(2026, 2, 14),
                },
                {
                    "chain_id": "29-1",
                    "posted_at": first,
                    "start_date": dt.date(2026, 2, 8),
                    "end_date": dt.date(2026, 2, 12),
                },
            ],
        )  # type: ignore[arg-type]
    )

    response = service.overview()

    assert len(response.notices) == 1
    notice = response.notices[0]
    assert notice.id == "29-1"
    assert notice.first_posted_at == first
    assert notice.posted_at == second
    assert notice.revisions == 1
    assert [p.start for p in notice.postings] == [
        dt.date(2026, 2, 8),
        dt.date(2026, 2, 10),
    ]
    assert response.plants == ["Freeport LNG"]
    assert response.pipelines == ["TETCO"]


def test_chain_without_posting_rows_falls_back_to_its_own_version():
    posted = dt.datetime(2026, 1, 3, 12, tzinfo=UTC)
    service = PipelineNoticesService(
        FakeRepository(
            latest=[_latest("29-2", "Cameron LNG", posted, end_date=None)], postings=[]
        )  # type: ignore[arg-type]
    )

    notice = service.overview().notices[0]

    assert notice.revisions == 0
    assert notice.postings[0].posted_at == posted
    assert notice.end is None
