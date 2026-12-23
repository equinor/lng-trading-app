import type { Notice, NoticeEventType } from "@/features/pipeline_notices/api"
import type { Outage, OutageType } from "@/features/plant_outages/api"
import { toMs } from "@/features/plant_outages/utils"
import type { Plant } from "@/features/plants/api"

const DAY_MS = 86_400_000

// A notice's dates and a source's outage dates rarely agree to the day.
const MATCH_TOLERANCE_DAYS = 7
// How far an open-ended notice period is drawn before it fades out.
export const OPEN_NOTICE_DRAW_DAYS = 14

export type ScopeChoice = "delivery" | "upstream" | "all"

export const SCOPE_OPTIONS: {
  key: ScopeChoice
  label: string
  title: string
}[] = [
  {
    key: "delivery",
    label: "Delivery point",
    title: "Notices about the plant's own delivery point",
  },
  {
    key: "upstream",
    label: "+ Upstream",
    title: "Also notices on the pipeline path that feeds the plant",
  },
  { key: "all", label: "All relevant", title: "Every LNG-relevant notice" },
]

const SCOPE_SETS: Record<ScopeChoice, ReadonlySet<string>> = {
  delivery: new Set(["lng_delivery_point"]),
  upstream: new Set(["lng_delivery_point", "upstream_path"]),
  all: new Set([
    "lng_delivery_point",
    "upstream_path",
    "system_wide",
    "link_only_unknown",
  ]),
}

export const EVENT_TYPE_LABEL: Record<NoticeEventType, string> = {
  planned_maintenance: "Planned maintenance",
  capacity_restriction: "Capacity restriction",
  unplanned_outage: "Unplanned outage",
  force_majeure: "Force majeure",
  ofo: "OFO",
  restriction_lifted: "Restriction lifted",
  cancelled: "Cancelled",
  other: "Other",
}

export const SCOPE_LABEL: Record<string, string> = {
  lng_delivery_point: "Delivery point",
  upstream_path: "Upstream path",
  system_wide: "System-wide",
  none: "None",
  link_only_unknown: "Link only",
}

/** A notice placed on an outage plant's row of the timeline. */
export type NoticeMarker = {
  // Chain id plus the outage plant, since one notice can sit on two rows (LNG Canada phases)
  key: string
  notice: Notice
  // The plant as the outage events name it
  plant: string
  // The day the pipeline first gave the current start date (YYYY-MM-DD)
  announced: string
  // The day of the latest posting
  posted: string
  start: string | null
  end: string | null
  // Days between announcing and the start of the period; null without a start
  leadDays: number | null
  // Outages this notice lines up with
  matches: string[]
}

const day = (iso: string) => iso.slice(0, 10)

/** Outage plant names of every plant that has a pipeline notice mapping. */
export function coveredOutagePlants(registry: Plant[]): Set<string> {
  const covered = new Set<string>()
  for (const plant of registry) {
    if (plant.notice_plants.length) {
      for (const name of plant.outage_names) covered.add(name)
    }
  }
  return covered
}

/**
 * The first posting in a chain that gave the current start date. A notice that is re-posted
 * daily (pipeline conditions) has a first posting months before the day it is now about, so
 * the lead time counts from when these dates first appeared.
 */
export function announcedOn(notice: Notice): string {
  if (notice.start) {
    const first = notice.postings.find((p) => p.start === notice.start)
    if (first) return day(first.posted_at)
  }
  return day(notice.first_posted_at)
}

/**
 * Notices of the chosen scope placed on the plants the outage page shows, through the registry.
 * Notices for plants that have no row in view are left out.
 */
export function buildMarkers(
  notices: Notice[],
  registry: Plant[],
  scope: ScopeChoice,
  plantsInView: Iterable<string>,
): NoticeMarker[] {
  const rows = new Set(plantsInView)
  const outageNames = new Map<string, string[]>()
  for (const plant of registry) {
    for (const alias of plant.notice_plants) {
      outageNames.set(alias, plant.outage_names)
    }
  }
  const allowed = SCOPE_SETS[scope]
  const markers: NoticeMarker[] = []
  for (const notice of notices) {
    if (!allowed.has(notice.impact_scope)) continue
    for (const plant of outageNames.get(notice.plant) ?? []) {
      if (!rows.has(plant)) continue
      const announced = announcedOn(notice)
      markers.push({
        key: `${notice.id}|${plant}`,
        notice,
        plant,
        announced,
        posted: day(notice.posted_at),
        start: notice.start,
        end: notice.end,
        leadDays: notice.start
          ? Math.round((toMs(notice.start) - toMs(announced)) / DAY_MS)
          : null,
        matches: [],
      })
    }
  }
  return markers
}

/** First and last day a marker occupies on the axis: its pins as well as its period. */
export function markerSpan(marker: NoticeMarker): { from: number; to: number } {
  const points = [toMs(marker.announced), toMs(marker.posted)]
  if (marker.start) points.push(toMs(marker.start))
  if (marker.end) points.push(toMs(marker.end))
  else if (marker.start)
    points.push(toMs(marker.start) + OPEN_NOTICE_DRAW_DAYS * DAY_MS)
  return { from: Math.min(...points), to: Math.max(...points) }
}

export function inWindow(marker: NoticeMarker, fromMs: number, toMs_: number) {
  const span = markerSpan(marker)
  return span.from <= toMs_ && span.to >= fromMs
}

// Lifted and cancelled notices describe the end of something, not an outage.
const NEVER_MATCH: ReadonlySet<string> = new Set([
  "restriction_lifted",
  "cancelled",
])

function allowsOutageType(
  type: NoticeEventType | null,
  outageType: OutageType,
): boolean {
  if (type === "planned_maintenance") return outageType === "planned"
  if (type === "unplanned_outage" || type === "force_majeure")
    return outageType === "unplanned"
  return true
}

/**
 * Pair notices with the outages whose dates they line up with, on the same plant. Fills
 * `marker.matches` and returns the reverse lookup. A notice with no end date is taken to cover
 * its start day only, so the tolerance decides whether it lines up.
 */
export function matchNotices(
  events: Outage[],
  markers: NoticeMarker[],
): Map<string, NoticeMarker[]> {
  const byPlant = new Map<string, Outage[]>()
  for (const event of events) {
    const list = byPlant.get(event.plant)
    if (list) list.push(event)
    else byPlant.set(event.plant, [event])
  }
  const tolerance = MATCH_TOLERANCE_DAYS * DAY_MS
  const byEvent = new Map<string, NoticeMarker[]>()
  for (const marker of markers) {
    marker.matches = []
    if (!marker.start) continue
    const type = marker.notice.event_type
    if (type && NEVER_MATCH.has(type)) continue
    const from = toMs(marker.start) - tolerance
    const to = toMs(marker.end ?? marker.start) + tolerance
    for (const event of byPlant.get(marker.plant) ?? []) {
      if (!allowsOutageType(type, event.outage_type)) continue
      const eventStart = toMs(event.start)
      const eventEnd = event.end ? toMs(event.end) : Number.POSITIVE_INFINITY
      if (eventStart <= to && eventEnd >= from) {
        marker.matches.push(event.id)
        const list = byEvent.get(event.id)
        if (list) list.push(marker)
        else byEvent.set(event.id, [marker])
      }
    }
  }
  return byEvent
}

const MAX_NOTICE_LANES = 3

/** Lane index per marker in one plant's notice block, so overlapping notices stay readable. */
export function packNoticeLanes(markers: NoticeMarker[]) {
  const lane = new Map<string, number>()
  const sorted = [...markers]
    .map((marker) => ({ marker, ...markerSpan(marker) }))
    .sort((a, b) => a.from - b.from)
  const ends: number[] = []
  for (const item of sorted) {
    let index = ends.findIndex((end) => end < item.from)
    if (index === -1) {
      index = ends.length < MAX_NOTICE_LANES ? ends.length : ends.length - 1
      if (index === ends.length) ends.push(0)
    }
    ends[index] = item.to
    lane.set(item.marker.key, index)
  }
  return { lane, count: ends.length }
}

export function formatLead(days: number | null): string {
  if (days === null) return ""
  if (days === 0) return "same day"
  if (days < 0) return `${-days} d after start`
  return `${days} d ahead`
}
