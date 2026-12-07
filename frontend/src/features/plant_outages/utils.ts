import type { OutageEvent, OutageType } from "@/features/plant_outages/api"

export const TYPE_LABEL: Record<OutageType, string> = {
  planned: "Planned",
  unplanned: "Unplanned",
}

export const TYPE_BAR: Record<OutageType, string> = {
  planned: "bg-sky-500",
  unplanned: "bg-rose-500",
}

export const TYPE_TEXT: Record<OutageType, string> = {
  planned: "text-sky-600 dark:text-sky-400",
  unplanned: "text-rose-600 dark:text-rose-400",
}

const DAY_MS = 86_400_000

export const toMs = (iso: string) => Date.parse(`${iso}T00:00:00Z`)
export const toIso = (ms: number) => new Date(ms).toISOString().slice(0, 10)
export const addDays = (iso: string, days: number) =>
  toIso(toMs(iso) + days * DAY_MS)

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
})

export const formatDate = (iso: string | null) =>
  iso ? dateFormat.format(toMs(iso)) : ""

export const formatNumber = (value: number | null, digits = 2) =>
  value === null
    ? ""
    : value.toLocaleString(undefined, { maximumFractionDigits: digits })

/** How long an event ran, for the hover card; open-ended events have no fixed length. */
export function formatPeriod(event: OutageEvent) {
  const end = event.end ? formatDate(event.end) : "no end date"
  return `${formatDate(event.start)} to ${end}${event.open_ended ? " (open-ended)" : ""}`
}

// --- Period presets ---

export type PresetKey = string

export type Preset = { key: PresetKey; label: string }

const RECENT = "recent"
const PAST_3_YEARS = "past3"
const ALL = "all"
export const DEFAULT_PRESET: PresetKey = RECENT

export function presetOptions(today: string): Preset[] {
  const year = Number(today.slice(0, 4))
  return [
    { key: RECENT, label: "Past + next 12 months" },
    { key: String(year - 1), label: String(year - 1) },
    { key: String(year), label: String(year) },
    { key: String(year + 1), label: String(year + 1) },
    { key: PAST_3_YEARS, label: "Past 3 years" },
    { key: ALL, label: "All dates" },
  ]
}

/** The period a preset covers. `undefined` bounds mean no limit (every date). */
export function presetRange(
  key: PresetKey,
  today: string,
): { start?: string; end?: string } {
  if (key === ALL) return {}
  if (key === PAST_3_YEARS)
    return { start: addDays(today, -1095), end: addDays(today, 365) }
  if (/^\d{4}$/.test(key)) return { start: `${key}-01-01`, end: `${key}-12-31` }
  return { start: addDays(today, -365), end: addDays(today, 365) }
}

// --- Timeline geometry ---

export type Tick = { ms: number; label: string }

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
]

/** Month starts across the period, labelled by year, quarter or month depending on its length. */
export function axisTicks(startMs: number, endMs: number): Tick[] {
  const days = (endMs - startMs) / DAY_MS
  const step = days > 365 * 4 ? 12 : days > 400 ? 3 : 1
  const first = new Date(startMs)
  // Months counted from year 0, so rounding up to a multiple of the step lands on a calendar
  // quarter or year start (the step divides 12).
  let index =
    first.getUTCFullYear() * 12 +
    first.getUTCMonth() +
    (first.getUTCDate() > 1 ? 1 : 0)
  index = Math.ceil(index / step) * step
  const ticks: Tick[] = []
  for (; ; index += step) {
    const year = Math.floor(index / 12)
    const month = index % 12
    const ms = Date.UTC(year, month, 1)
    if (ms > endMs) break
    ticks.push({
      ms,
      label:
        step === 12
          ? String(year)
          : `${MONTHS[month]} ${String(year).slice(2)}`,
    })
  }
  return ticks
}

// --- Lanes: one block of lanes per source, so overlapping events never hide each other ---

export const LANE_HEIGHT = 9
export const LANE_GAP = 2
const MAX_LANES_PER_SOURCE = 4

/**
 * Lane index for each event of one plant. Sources get their own lanes, top to bottom in the
 * order given, and events of one source that overlap move to the next lane (up to a limit, after
 * which they share the last one).
 */
export function packLanes(events: OutageEvent[], sources: string[]) {
  const lane = new Map<string, number>()
  let offset = 0
  for (const source of sources) {
    const own = events
      .filter((e) => e.source === source)
      .sort((a, b) => a.start.localeCompare(b.start))
    const ends: number[] = []
    for (const event of own) {
      const start = toMs(event.start)
      let index = ends.findIndex((end) => end < start)
      if (index === -1) {
        index =
          ends.length < MAX_LANES_PER_SOURCE ? ends.length : ends.length - 1
        if (index === ends.length) ends.push(0)
      }
      ends[index] = event.end ? toMs(event.end) : Number.POSITIVE_INFINITY
      lane.set(event.id, offset + index)
    }
    offset += ends.length
  }
  return { lane, count: Math.max(offset, 1) }
}
