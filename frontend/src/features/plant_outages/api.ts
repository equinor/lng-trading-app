import { apiRequest } from "@/services/api_client"

const BASE = "/api/v1/plant-outages"

export type OutageType = "planned" | "unplanned"
export type DatePrecision = "day" | "day_from_comment" | "month"

/** One source's account of an outage: the row as the source gave it. */
export type SourceReport = {
  event_id: string
  // WoodMac, Kpler, Platts or Kayrros
  source: string
  // The train as this source names it
  train: string | null
  // source, comment, comment_split, inferred, or null for a plant-level row
  train_basis: string | null
  outage_type: OutageType
  start: string
  end: string | null
  open_ended: boolean
  date_precision: DatePrecision | null
  duration_days: number | null
  offline_mmtpa: number | null
  total_mmtpa: number | null
  // Lost volume of the whole event, not just the days in view
  lost_mt: number | null
  confidence: string | null
  comment: string | null
  // How the silver step attributed a WoodMac plant total
  attribution_note: string | null
}

/** One outage, whichever sources report it, with the dates they agree on best. */
export type Outage = {
  id: string
  // Outages at one plant whose dates touch share a parent; a lone outage is its own parent
  parent_id: string
  plant: string
  country: string
  train_no: number | null
  // "T2", a source's own name when it has no number, or null for a plant-wide outage
  train: string | null
  // Best basis among the sources for the train
  train_basis: string | null
  // Trains a plant-level outage names when it covers several (a WoodMac allocation)
  trains_covered: string[]
  // The whole plant was off, as opposed to part of it
  plant_wide: boolean
  // A run of WoodMac month-only figures folded into one outage: an allocation, not an event
  allocation: boolean
  // Planned when any source announced it as planned
  outage_type: OutageType
  types_disagree: boolean
  start: string
  // null when the best-dated sources give no end
  end: string | null
  open_ended: boolean
  // Under way today
  active: boolean
  // Best among the sources
  date_precision: DatePrecision
  duration_days: number | null
  // Largest figure any source gives
  offline_mmtpa: number | null
  // In the order the page lists them
  sources: string[]
  reports: SourceReport[]
}

export type PlantRow = {
  plant: string
  country: string
  outages: number
  active_outages: number
  sources: string[]
  // Train labels with outages in view, in order; empty when all are plant-wide
  trains: string[]
}

export type CountryFacet = { name: string; plants: number; outages: number }
export type SourceFacet = { name: string; outages: number }

export type Facets = {
  countries: CountryFacet[]
  sources: SourceFacet[]
  first_date: string | null
  last_date: string | null
}

export type SourceSummary = {
  source: string
  outages: number
  // Outages no other source reports
  sole_outages: number
  plants: number
  active_outages: number
  lost_mt: number
}

export type Summary = {
  plants: number
  plants_out_now: number
  outages: number
  active_outages: number
  planned: number
  unplanned: number
  // Outages reported by more than one source
  multi_source: number
  by_source: SourceSummary[]
}

export type OverviewResponse = {
  today: string
  start: string | null
  end: string | null
  facets: Facets
  plants: PlantRow[]
  outages: Outage[]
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
