import { apiRequest } from "@/services/api_client"

const BASE = "/api/v1/pipeline-notices"

export type ImpactScope =
  | "lng_delivery_point"
  | "upstream_path"
  | "system_wide"
  | "none"
  | "link_only_unknown"

export type NoticeEventType =
  | "planned_maintenance"
  | "capacity_restriction"
  | "unplanned_outage"
  | "force_majeure"
  | "ofo"
  | "restriction_lifted"
  | "cancelled"
  | "other"

/** One version of a notice: when it was posted and the dates it gave then. */
export type NoticePosting = {
  posted_at: string
  start: string | null
  end: string | null
}

export type Notice = {
  // The chain id: one notice through all its revisions
  id: string
  notice_id: string
  // As the notice location map names the plant; the registry maps it to other sources
  plant: string
  pipeline: string
  pipeline_name: string | null
  point: string | null
  posted_at: string
  first_posted_at: string
  revisions: number
  notice_type: string | null
  subject: string | null
  impact_scope: ImpactScope
  event_type: NoticeEventType | null
  status: string | null
  // The period the latest version is for; null when the notice gives no dates
  start: string | null
  end: string | null
  end_date_source: string | null
  capacity_bcfd: number | null
  capacity_kind: string | null
  summary: string | null
  is_open: boolean
  is_active_today: boolean
  // Oldest first
  postings: NoticePosting[]
}

export type NoticesResponse = {
  notices: Notice[]
  plants: string[]
  pipelines: string[]
}

export function getNotices() {
  return apiRequest<NoticesResponse>(`${BASE}/overview`)
}
