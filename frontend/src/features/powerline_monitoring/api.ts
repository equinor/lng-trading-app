import { apiRequest } from "@/services/api_client"

const BASE = "/api/v1/powerline-monitoring"

export type ReadingPoint = {
  // Start of the UTC hour
  ts: string
  value: number
}

export type HourRow = {
  // UTC hour of day, 0 to 23
  hour: number
  // One per date; null where no reading exists
  values: (number | null)[]
  average: number | null
}

export type FacilitySeries = {
  facility: string
  // Mean of every reading in the window
  average: number
  points: ReadingPoint[]
  // The hour table's columns, oldest first (YYYY-MM-DD)
  dates: string[]
  date_averages: (number | null)[]
  hours: HourRow[]
}

export type OverviewResponse = {
  days: number
  latest: string | null
  facilities: FacilitySeries[]
}

export function getOverview(days: number) {
  return apiRequest<OverviewResponse>(`${BASE}/overview`, {
    query: { days: String(days) },
  })
}
