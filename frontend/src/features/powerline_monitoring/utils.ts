export const DAY_OPTIONS = [3, 7, 14] as const
export const DEFAULT_DAYS = 7

// Line and fill colour per facility, in the order the facilities come back.
export const SERIES_COLORS = ["#2f9bff", "#2a3a9c"]

// A reading this far below the facility's average is flagged red. Between the average and that
// level it is grey, and at or above the average it is green.
export const LOW_FRACTION = 0.05

export const TOOLTIP_STYLE = {
  background: "var(--popover)",
  border: "1px solid var(--border)",
  borderRadius: 8,
  color: "var(--foreground)",
  fontSize: 12,
}

const DAY_MS = 86_400_000

export const formatReading = (value: number | null) =>
  value === null ? "" : value.toFixed(2)

const dayLabel = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  timeZone: "UTC",
})

const dayHourLabel = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "UTC",
})

export const formatDay = (ms: number) => dayLabel.format(ms)
export const formatDayHour = (ms: number) => `${dayHourLabel.format(ms)} UTC`
export const isoToMs = (iso: string) => Date.parse(`${iso}T00:00:00Z`)

/** Every UTC midnight from the first reading to the last, for the chart's date ticks. */
export function midnightTicks(first: number, last: number) {
  const ticks: number[] = []
  for (let t = Math.ceil(first / DAY_MS) * DAY_MS; t <= last; t += DAY_MS) {
    ticks.push(t)
  }
  return ticks
}

/** Axis limits that leave a little room around the readings, since the scale need not start at 0. */
export function paddedDomain(values: number[]): [number, number] {
  if (values.length === 0) return [0, 1]
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  const pad = Math.max((hi - lo) * 0.08, 0.1)
  return [Math.floor((lo - pad) * 10) / 10, Math.ceil((hi + pad) * 10) / 10]
}

export type Tone = "high" | "mid" | "low"

export function toneOf(value: number, average: number): Tone {
  if (value >= average) return "high"
  return value >= average * (1 - LOW_FRACTION) ? "mid" : "low"
}

export const TONE_CLASS: Record<Tone, string> = {
  high: "text-emerald-600 dark:text-emerald-400",
  mid: "text-muted-foreground",
  low: "text-rose-600 font-medium dark:text-rose-400",
}
