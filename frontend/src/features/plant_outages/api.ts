import { apiRequest } from "@/services/api_client"

const BASE = "/api/v1/plant-outages"

export type OutageType = "planned" | "unplanned"

export type OutageEvent = {
  id: string
  plant: string
  // Set for events reported per train
  train: string | null
  country: string
  // WoodMac, Kpler, Platts or Kayrros
  source: string
  level: string
  outage_type: OutageType
  start: string
  // null when the source gives no end date
  end: string | null
  open_ended: boolean
  // Under way today
  active: boolean
  date_precision: string | null
  duration_days: number | null
  offline_mmtpa: number | null
  total_mmtpa: number | null
  // Lost volume of the whole event, not just the days in view
  lost_mt: number | null
  confidence: string | null
  comment: string | null
}

export type PlantRow = {
  plant: string
  country: string
  events: number
  active_events: number
  // In the order the timeline draws them
  sources: string[]
}

export type CountryFacet = { name: string; plants: number; events: number }
export type SourceFacet = { name: string; events: number }

export type Facets = {
  countries: CountryFacet[]
  sources: SourceFacet[]
  first_date: string | null
  last_date: string | null
}

export type SourceSummary = {
  source: string
  events: number
  plants: number
  active_events: number
  lost_mt: number
}

export type Summary = {
  plants: number
  plants_out_now: number
  events: number
  active_events: number
  planned: number
  unplanned: number
  by_source: SourceSummary[]
}

export type OverviewResponse = {
  today: string
  start: string | null
  end: string | null
  facets: Facets
  plants: PlantRow[]
  events: OutageEvent[]
  summary: Summary
}

export type OverviewParams = {
  countries: string[]
  sources: string[]
  types: OutageType[]
  start?: string
  end?: string
}

// Country names can contain commas, so lists are joined with "|".
const join = (values: string[]) => values.join("|")

export function getOverview(params: OverviewParams) {
  const query: Record<string, string> = {}
  if (params.countries.length) query.countries = join(params.countries)
  if (params.sources.length) query.sources = join(params.sources)
  if (params.types.length) query.types = join(params.types)
  if (params.start) query.start = params.start
  if (params.end) query.end = params.end
  return apiRequest<OverviewResponse>(`${BASE}/overview`, { query })
}
