import type {
  DatePrecision,
  Outage,
  OutageType,
} from "@/features/plant_outages/api"

export type BarType = OutageType | "mixed"

export const TYPE_LABEL: Record<BarType, string> = {
  planned: "Planned",
  unplanned: "Unplanned",
  mixed: "Planned and unplanned",
}

export const TYPE_BAR: Record<BarType, string> = {
  planned: "bg-sky-500",
  unplanned: "bg-rose-500",
  // A plant-level bar holding both: split diagonally between the two colours.
  mixed:
    "bg-[linear-gradient(135deg,var(--color-sky-500)_50%,var(--color-rose-500)_50%)]",
}

export const TYPE_TEXT: Record<BarType, string> = {
  planned: "text-sky-600 dark:text-sky-400",
  unplanned: "text-rose-600 dark:text-rose-400",
  mixed: "text-foreground",
}

export const TYPE_OUTLINE: Record<BarType, string> = {
  planned: "border-sky-500",
  unplanned: "border-rose-500",
  mixed: "border-foreground/60",
}

export const TYPE_BADGE: Record<OutageType, string> = {
  planned: "border-sky-500/50 bg-sky-500/15 text-sky-700 dark:text-sky-300",
  unplanned:
    "border-rose-500/50 bg-rose-500/15 text-rose-700 dark:text-rose-300",
}

export const PRECISION_LABEL: Record<DatePrecision, string> = {
  day: "to the day",
  day_from_comment: "from the source's comment",
  month: "to the month only",
}

export const formatDays = (days: number) =>
  `${days} ${days === 1 ? "day" : "days"}`

/** Sources in the order the page lists them, matching the backend. */
export const SOURCE_ORDER = ["WoodMac", "Kpler", "Platts", "Kayrros"]

/** Initial and colour for each source, used wherever sources are listed. */
export const SOURCE_BADGE: Record<
  string,
  { initial: string; className: string }
> = {
  WoodMac: { initial: "W", className: "bg-teal-600 text-white" },
  Kpler: { initial: "K", className: "bg-indigo-600 text-white" },
  Platts: { initial: "P", className: "bg-amber-600 text-white" },
  Kayrros: { initial: "Y", className: "bg-emerald-700 text-white" },
}

export const sourceBadge = (source: string) =>
  SOURCE_BADGE[source] ?? {
    initial: source.slice(0, 1).toUpperCase(),
    className: "bg-muted-foreground text-background",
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

type Period = { start: string; end: string | null; open_ended: boolean }

/** How long an outage ran; open-ended outages have no fixed length. */
export function formatPeriod(period: Period) {
  const end = period.end ? formatDate(period.end) : "no end date"
  return `${formatDate(period.start)} to ${end}${period.open_ended ? " (open-ended)" : ""}`
}

export const TRAIN_BASIS_NOTE: Record<string, string> = {
  comment: "train read from the source's comment",
  comment_split: "one of several trains named in the source's comment",
  inferred: "train inferred from the capacity taken offline",
}

/** "Plant-wide" or the train label, for row labels and headings. */
export const trainLabel = (train: string | null) => train ?? "Plant-wide"

// --- Slots: which row of an expanded plant an outage belongs to ---

export const WHOLE_PLANT = "__whole__"
export const TRAIN_NOT_STATED = "__unstated__"
// The expanded row that holds both kinds of plant-level outage
export const PLANT_LEVEL = "__plant__"

/** The row an outage sits in when its plant is expanded: whole plant, a train, or train not stated. */
export const slotOf = (outage: Pick<Outage, "plant_wide" | "train">) =>
  outage.plant_wide ? WHOLE_PLANT : (outage.train ?? TRAIN_NOT_STATED)

export const slotLabel = (slot: string) =>
  slot === WHOLE_PLANT
    ? "Whole plant"
    : slot === TRAIN_NOT_STATED
      ? "Train not stated"
      : slot === PLANT_LEVEL
        ? "Plant-level"
        : slot

export const isTrainSlot = (slot: string) =>
  slot !== WHOLE_PLANT && slot !== TRAIN_NOT_STATED && slot !== PLANT_LEVEL

/** How an outage is labelled wherever one is named: "Whole plant", "T2", "T1, T2, T4" or "Train not stated". */
export const outageLabel = (
  outage: Pick<Outage, "plant_wide" | "train" | "trains_covered">,
) =>
  !outage.plant_wide &&
  !outage.train &&
  (outage.trains_covered?.length ?? 0) > 0
    ? outage.trains_covered.join(", ")
    : slotLabel(slotOf(outage))

/** Trains first in number order, then named trains; whole plant and unstated come before them. */
export function slotOrder(a: string, b: string) {
  const rank = (slot: string) =>
    isTrainSlot(slot) ? 2 : slot === PLANT_LEVEL || slot === WHOLE_PLANT ? 0 : 1
  if (rank(a) !== rank(b)) return rank(a) - rank(b)
  const na = /^T(\d+)$/.exec(a)
  const nb = /^T(\d+)$/.exec(b)
  if (na && nb) return Number(na[1]) - Number(nb[1])
  if (na) return -1
  if (nb) return 1
  return a.localeCompare(b)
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

// --- Lanes: overlapping outages in one row move down a lane, so none hides another ---

export const LANE_HEIGHT = 14
export const LANE_GAP = 3
const MAX_LANES = 6

type Spanned = { id: string; start: string; end: string | null }

/**
 * Lane index for each outage of one row (a plant, or one of its trains). Outages that overlap
 * move to the next lane, up to a limit, after which they share the last one.
 */
export function packLanes(items: Spanned[]) {
  const lane = new Map<string, number>()
  const sorted = [...items].sort((a, b) => a.start.localeCompare(b.start))
  const ends: number[] = []
  for (const item of sorted) {
    const start = toMs(item.start)
    let index = ends.findIndex((end) => end < start)
    if (index === -1) {
      index = ends.length < MAX_LANES ? ends.length : ends.length - 1
      if (index === ends.length) ends.push(0)
    }
    ends[index] = item.end ? toMs(item.end) : Number.POSITIVE_INFINITY
    lane.set(item.id, index)
  }
  return { lane, count: Math.max(ends.length, 1) }
}

// --- Plant-level groups: what a collapsed plant row draws ---

/** Outages at one plant drawn as one bar: a parent from the silver step, or a run of touching same-type outages. */
export type OutageGroup = {
  key: string
  plant: string
  // The type every member has; "mixed" when a parent holds both
  outage_type: OutageType | "mixed"
  start: string
  end: string | null
  open_ended: boolean
  // Every member is known to the month only
  month_only: boolean
  // Oldest start first
  members: Outage[]
}

function absorb(group: OutageGroup, outage: Outage) {
  group.members.push(outage)
  if (outage.start < group.start) group.start = outage.start
  if (group.end !== null) {
    group.end =
      outage.end === null
        ? null
        : outage.end > group.end
          ? outage.end
          : group.end
  }
  group.open_ended = group.open_ended || outage.open_ended
  group.month_only = group.month_only && outage.date_precision === "month"
  if (group.outage_type !== outage.outage_type) group.outage_type = "mixed"
}

/**
 * Merge a plant's outages into plant-level groups. Outages that share a parent (the silver
 * step's plant-level roll-up) are always one bar, whatever their types. Parents of one type
 * whose dates touch are then merged too, so WoodMac's month buckets, which have no parent of
 * their own, become one bar per run rather than one per train. An outage with no end date
 * keeps its group open to everything after it.
 */
export function groupOutages(outages: Outage[]): OutageGroup[] {
  const byParent = new Map<string, OutageGroup>()
  for (const outage of outages) {
    const parent = byParent.get(outage.parent_id)
    if (parent) absorb(parent, outage)
    else
      byParent.set(outage.parent_id, {
        key: `${outage.plant}|${outage.parent_id}`,
        plant: outage.plant,
        outage_type: outage.outage_type,
        start: outage.start,
        end: outage.end,
        open_ended: outage.open_ended,
        month_only: outage.date_precision === "month",
        members: [outage],
      })
  }

  const groups: OutageGroup[] = []
  const parents = [...byParent.values()].sort((a, b) =>
    a.start.localeCompare(b.start),
  )
  // Any outage under way, whatever its type, extends the current bar: a row shows the periods
  // the plant (or train) had something going on, and the panel says what.
  let current: OutageGroup | undefined
  for (const parent of parents) {
    const joins =
      current !== undefined &&
      (current.end === null || toMs(parent.start) <= toMs(current.end) + DAY_MS)
    if (current && joins) {
      for (const member of parent.members) absorb(current, member)
    } else {
      groups.push(parent)
      current = parent
    }
  }
  for (const group of groups) {
    group.members.sort((a, b) => a.start.localeCompare(b.start))
  }
  return groups
}
