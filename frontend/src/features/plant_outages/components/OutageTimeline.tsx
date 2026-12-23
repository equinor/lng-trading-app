import { ChevronDown, ChevronRight } from "lucide-react"
import {
  type FocusEvent,
  type MouseEvent,
  useCallback,
  useMemo,
  useState,
} from "react"

import type { Outage, PlantRow } from "@/features/plant_outages/api"
import { NoticeTooltip } from "@/features/plant_outages/components/NoticeTooltip"
import {
  GroupTooltip,
  OutageTooltip,
} from "@/features/plant_outages/components/OutageTooltip"
import {
  type NoticeMarker,
  OPEN_NOTICE_DRAW_DAYS,
  packNoticeLanes,
} from "@/features/plant_outages/notices"
import {
  axisTicks,
  type BarType,
  formatPeriod,
  groupOutages,
  isTrainSlot,
  LANE_GAP,
  LANE_HEIGHT,
  type OutageGroup,
  outageLabel,
  PLANT_LEVEL,
  packLanes,
  slotLabel,
  slotOf,
  slotOrder,
  TYPE_BAR,
  TYPE_LABEL,
  TYPE_OUTLINE,
  toMs,
} from "@/features/plant_outages/utils"
import { cn } from "@/lib/utils"

const LABEL_WIDTH = 230
const HEADER_HEIGHT = 28
const ROW_PADDING = 5
const DAY_MS = 86_400_000
// A one-day outage on a long period would be under a pixel wide; this keeps it hoverable.
const MIN_BAR_PX = 5
// The notice block sits under the outages, a little apart from them.
const NOTICE_GAP = 4
const NOTICE_LANE_HEIGHT = 9
const PIN_PX = 7

type Props = {
  plants: PlantRow[]
  outages: Outage[]
  /** Pipeline notices to draw, already placed on the outage plant names and limited to the period. */
  notices: NoticeMarker[]
  /** Outages each notice lines up with, by outage id. */
  outageNotices: Map<string, NoticeMarker[]>
  /** First and last day shown (YYYY-MM-DD). */
  from: string
  to: string
  today: string
  /** Plant whose outages are listed below the chart. */
  selectedPlant: string | null
  onSelectPlant: (plant: string | null) => void
  /** Outages open in the details panel: one, or the members of a plant-level bar. */
  selected: string[]
  onSelect: (ids: string[] | null) => void
}

type Row =
  | { kind: "country"; name: string; plants: number }
  | {
      kind: "plant"
      plant: PlantRow
      expanded: boolean
      // The plant-level outages (whole plant, or train not stated), merged where they touch
      groups: OutageGroup[]
      lane: Map<string, number>
      lanes: number
      notices: NoticeMarker[]
      noticeLane: Map<string, number>
      noticeLanes: number
    }
  | {
      kind: "slot"
      plant: PlantRow
      // Whole plant, a train, or train not stated
      slot: string
      groups: OutageGroup[]
      lane: Map<string, number>
      lanes: number
    }

type Target =
  | { kind: "outage"; outage: Outage }
  | { kind: "group"; group: OutageGroup }
  | { kind: "notice"; marker: NoticeMarker }

type Hover = Target & {
  x: number
  y: number
  /** A tooltip from the pointer goes away on scroll; one from the keyboard stays with its bar. */
  by: "mouse" | "focus"
}

const targetKey = (target: Target | null) =>
  target === null
    ? null
    : target.kind === "outage"
      ? `o:${target.outage.id}`
      : target.kind === "group"
        ? `g:${target.group.key}`
        : `n:${target.marker.key}`

/** What one bar stands for: a single outage, or a plant-level group of them. */
type Bar = {
  key: string
  plant: string
  outage_type: BarType
  start: string
  end: string | null
  open_ended: boolean
  month_only: boolean
  ids: string[]
  label: string
  data: Record<string, string>
}

/**
 * One row per plant, grouped by country, on a shared time axis. The plant row draws the
 * plant-level outages (whole plant, or train not stated), touching ones merged into one bar;
 * expanding the plant adds one row per train underneath. Clicking a bar opens the details with
 * every source's account. Pipeline notices for the plant sit in their own block
 * under the outages: a pin where the pipeline announced the dates, a dotted lead to the period it
 * is for, and an outlined span over it.
 *
 * Hovering is handled once on the whole chart rather than on every bar, and the bars are built
 * only when the data, the selection or the expansion change, so moving the pointer only redraws
 * the tooltip.
 */
export function OutageTimeline({
  plants,
  outages,
  notices,
  outageNotices,
  from,
  to,
  today,
  selectedPlant,
  onSelectPlant,
  selected,
  onSelect,
}: Props) {
  const [hover, setHover] = useState<Hover | null>(null)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())

  // Bars for every row, whether or not the plant is expanded right now. Collapsed, the plant row
  // aggregates every outage at the plant; expanded, a plant-level row (whole plant, or train not
  // stated) and one row per train take over.
  const { groupsByPlant, groupsBySlot, slotsByPlant, groupByKey } =
    useMemo(() => {
      const byPlant = new Map<string, Outage[]>()
      for (const outage of outages) {
        const list = byPlant.get(outage.plant)
        if (list) list.push(outage)
        else byPlant.set(outage.plant, [outage])
      }
      const groupsByPlant = new Map<string, OutageGroup[]>()
      const groupsBySlot = new Map<string, OutageGroup[]>()
      const slotsByPlant = new Map<string, string[]>()
      const groupByKey = new Map<string, OutageGroup>()
      for (const [plant, own] of byPlant) {
        const groups = groupOutages(own)
        groupsByPlant.set(plant, groups)
        for (const group of groups) groupByKey.set(group.key, group)
        const bySlot = new Map<string, Outage[]>()
        for (const outage of own) {
          const slot = slotOf(outage)
          const row = isTrainSlot(slot) ? slot : PLANT_LEVEL
          const list = bySlot.get(row)
          if (list) list.push(outage)
          else bySlot.set(row, [outage])
        }
        const slots: string[] = []
        for (const [slot, theirs] of bySlot) {
          slots.push(slot)
          const slotGroups = groupOutages(theirs).map((group) => ({
            ...group,
            key: `${group.key}|${slot}`,
          }))
          groupsBySlot.set(`${plant}|${slot}`, slotGroups)
          for (const group of slotGroups) groupByKey.set(group.key, group)
        }
        slotsByPlant.set(plant, slots.sort(slotOrder))
      }
      return { groupsByPlant, groupsBySlot, slotsByPlant, groupByKey }
    }, [outages])

  const expandable = useMemo(
    () =>
      plants
        .filter((p) => (slotsByPlant.get(p.plant) ?? []).some(isTrainSlot))
        .map((p) => p.plant),
    [plants, slotsByPlant],
  )
  const toggle = useCallback((plant: string) => {
    setExpanded((current) => {
      const next = new Set(current)
      if (next.has(plant)) next.delete(plant)
      else next.add(plant)
      return next
    })
  }, [])
  const allExpanded =
    expandable.length > 0 && expandable.every((p) => expanded.has(p))

  const outageById = useMemo(
    () => new Map(outages.map((outage) => [outage.id, outage])),
    [outages],
  )
  const noticeByKey = useMemo(
    () => new Map(notices.map((marker) => [marker.key, marker])),
    [notices],
  )
  // Keyed on the hovered item, not the pointer position, so moving over one bar does not
  // rebuild the chart.
  const hoverKey = targetKey(hover)
  const linked = useMemo(() => {
    if (!hoverKey) return null
    const id = hoverKey.slice(2)
    const fromOutages = (ids: string[]) => {
      const withNotice = ids.filter((i) => outageNotices.get(i)?.length)
      if (!withNotice.length) return null
      return {
        outages: new Set(withNotice),
        notices: new Set(
          withNotice.flatMap((i) =>
            (outageNotices.get(i) ?? []).map((m) => m.key),
          ),
        ),
      }
    }
    if (hoverKey.startsWith("o:")) return fromOutages([id])
    if (hoverKey.startsWith("g:")) {
      const group = groupByKey.get(id)
      return group ? fromOutages(group.members.map((m) => m.id)) : null
    }
    const marker = noticeByKey.get(id)
    if (!marker?.matches.length) return null
    return { outages: new Set(marker.matches), notices: new Set([id]) }
  }, [hoverKey, outageNotices, noticeByKey, groupByKey])

  const chart = useMemo(() => {
    const start = toMs(from)
    const end = toMs(to) + DAY_MS
    const span = Math.max(end - start, DAY_MS)
    const pct = (ms: number) => ((ms - start) / span) * 100
    const ticks = axisTicks(start, end)
    const selectedSet = new Set(selected)

    const noticesByPlant = new Map<string, NoticeMarker[]>()
    for (const marker of notices) {
      const list = noticesByPlant.get(marker.plant)
      if (list) list.push(marker)
      else noticesByPlant.set(marker.plant, [marker])
    }

    const rows: Row[] = []
    let country: string | null = null
    for (const plant of plants) {
      if (plant.country !== country) {
        country = plant.country
        rows.push({
          kind: "country",
          name: country,
          plants: plants.filter((p) => p.country === country).length,
        })
      }
      const isExpanded =
        expanded.has(plant.plant) &&
        (slotsByPlant.get(plant.plant) ?? []).some(isTrainSlot)
      const groups = isExpanded ? [] : (groupsByPlant.get(plant.plant) ?? [])
      const packed = packLanes(
        groups.map((g) => ({ id: g.key, start: g.start, end: g.end })),
      )
      const ownNotices = noticesByPlant.get(plant.plant) ?? []
      const packedNotices = packNoticeLanes(ownNotices)
      rows.push({
        kind: "plant",
        plant,
        expanded: isExpanded,
        groups,
        lane: packed.lane,
        lanes: groups.length ? packed.count : 0,
        notices: ownNotices,
        noticeLane: packedNotices.lane,
        noticeLanes: packedNotices.count,
      })
      if (isExpanded) {
        for (const slot of slotsByPlant.get(plant.plant) ?? []) {
          const theirs = groupsBySlot.get(`${plant.plant}|${slot}`) ?? []
          const packedSlot = packLanes(
            theirs.map((g) => ({ id: g.key, start: g.start, end: g.end })),
          )
          rows.push({
            kind: "slot",
            plant,
            slot,
            groups: theirs,
            lane: packedSlot.lane,
            lanes: packedSlot.count,
          })
        }
      }
    }

    const todayMs = toMs(today)
    const showToday = todayMs >= start && todayMs <= end
    const dimmed = (isLinked: boolean) => linked !== null && !isLinked

    const sourceCount = (ids: string[]) =>
      new Set(ids.flatMap((id) => outageById.get(id)?.sources ?? [])).size
    const describe = (
      plant: string,
      type: BarType,
      period: { start: string; end: string | null; open_ended: boolean },
      ids: string[],
    ) => {
      const sources = sourceCount(ids)
      return `${plant}, ${TYPE_LABEL[type]}, ${formatPeriod(period)}, ${sources} ${sources === 1 ? "source" : "sources"}`
    }
    const ofOutage = (outage: Outage): Bar => ({
      key: outage.id,
      plant: outage.plant,
      outage_type: outage.outage_type,
      start: outage.start,
      end: outage.end,
      open_ended: outage.open_ended,
      month_only: outage.date_precision === "month",
      ids: [outage.id],
      label: `${outageLabel(outage)}: ${describe(outage.plant, outage.outage_type, outage, [outage.id])}`,
      data: { "data-outage-id": outage.id },
    })
    const ofGroup = (group: OutageGroup): Bar => {
      const ids = group.members.map((m) => m.id)
      return group.members.length === 1
        ? ofOutage(group.members[0])
        : {
            key: group.key,
            plant: group.plant,
            outage_type: group.outage_type,
            start: group.start,
            end: group.end,
            open_ended: group.open_ended,
            month_only: group.month_only,
            ids,
            label: `${ids.length} outages: ${describe(group.plant, group.outage_type, group, ids)}`,
            data: { "data-group-key": group.key },
          }
    }

    const bar = (item: Bar, lane: number) => {
      const barStart = Math.max(toMs(item.start), start)
      const barEnd = Math.min(item.end ? toMs(item.end) + DAY_MS : end, end)
      if (barEnd <= barStart) return null
      const left = pct(barStart)
      const width = pct(barEnd) - left
      const isSelected = item.ids.some((id) => selectedSet.has(id))
      const isLinked = item.ids.some((id) => linked?.outages.has(id))
      const hasNotice = item.ids.some(
        (id) => (outageNotices.get(id)?.length ?? 0) > 0,
      )
      const monthOnly = item.month_only
      return (
        <button
          key={item.key}
          type="button"
          {...item.data}
          aria-pressed={isSelected}
          aria-label={item.label}
          onClick={() => onSelect(isSelected ? null : item.ids)}
          className={cn(
            "absolute rounded-[3px] hover:z-10 hover:ring-2 hover:ring-foreground focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none",
            TYPE_BAR[item.outage_type],
            // Only a month is known: the bar is hollow so it is not read as a month-long outage.
            monthOnly && "border bg-transparent bg-none",
            monthOnly && TYPE_OUTLINE[item.outage_type],
            isSelected && "z-10 ring-2 ring-foreground",
            // A pipeline notice lines up with it: violet edge, like the notice itself.
            hasNotice && !isSelected && "ring-1 ring-violet-500",
            isLinked && "z-10 ring-2 ring-violet-600",
            (dimmed(isLinked) ||
              (selectedPlant && selectedPlant !== item.plant)) &&
              "opacity-30",
          )}
          style={{
            left: `${left}%`,
            width: `${width}%`,
            minWidth: MIN_BAR_PX,
            top: ROW_PADDING + lane * (LANE_HEIGHT + LANE_GAP),
            height: LANE_HEIGHT,
            // Open-ended outages fade out to the right: no return date is known.
            ...(item.open_ended
              ? {
                  maskImage:
                    "linear-gradient(to right, black 55%, transparent)",
                  WebkitMaskImage:
                    "linear-gradient(to right, black 55%, transparent)",
                }
              : {}),
          }}
        />
      )
    }

    return (
      <div className="relative min-w-[900px]">
        <div
          className="sticky top-0 z-20 flex border-b bg-background"
          style={{ height: HEADER_HEIGHT }}
        >
          <div
            className="flex shrink-0 items-center justify-between px-3 text-xs font-medium text-muted-foreground"
            style={{ width: LABEL_WIDTH }}
          >
            Plant / train
            {expandable.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  setExpanded(allExpanded ? new Set() : new Set(expandable))
                }
                className="rounded px-1.5 py-0.5 font-normal hover:bg-muted hover:text-foreground"
              >
                {allExpanded ? "Collapse all" : "Expand all"}
              </button>
            )}
          </div>
          <div className="relative flex-1 overflow-hidden">
            {ticks.map((tick) => (
              <span
                key={tick.ms}
                className="absolute top-1.5 pl-1 text-[10px] text-muted-foreground"
                style={{ left: `${pct(tick.ms)}%` }}
              >
                {tick.label}
              </span>
            ))}
            {showToday && (
              <span
                className="absolute top-1.5 -translate-x-1/2 rounded bg-amber-500 px-1 text-[10px] font-medium text-white"
                style={{ left: `${pct(todayMs)}%` }}
              >
                Today
              </span>
            )}
          </div>
        </div>

        <div
          className="pointer-events-none absolute bottom-0"
          style={{ left: LABEL_WIDTH, right: 0, top: HEADER_HEIGHT }}
        >
          {ticks.map((tick) => (
            <div
              key={tick.ms}
              className="absolute bottom-0 top-0 w-px bg-border/70"
              style={{ left: `${pct(tick.ms)}%` }}
            />
          ))}
          {showToday && (
            <div
              className="absolute bottom-0 top-0 w-px bg-amber-500"
              style={{ left: `${pct(todayMs)}%` }}
            />
          )}
        </div>

        {rows.map((row) => {
          if (row.kind === "country") {
            return (
              <div
                key={`country-${row.name}`}
                className="flex items-center border-b bg-muted/60 px-3 py-1 text-xs font-semibold"
              >
                {row.name}
                <span className="ml-2 font-normal text-muted-foreground">
                  {row.plants} {row.plants === 1 ? "plant" : "plants"}
                </span>
              </div>
            )
          }

          if (row.kind === "slot") {
            const { plant } = row
            const faded = selectedPlant && selectedPlant !== plant.plant
            const height =
              row.lanes * (LANE_HEIGHT + LANE_GAP) - LANE_GAP + ROW_PADDING * 2
            return (
              <div
                key={`${plant.plant}-${row.slot}`}
                className={cn(
                  "flex border-b border-dashed",
                  selectedPlant === plant.plant && "bg-muted/50",
                )}
              >
                <div
                  className={cn(
                    "shrink-0 py-1.5 pr-3 pl-9 text-xs",
                    row.slot === PLANT_LEVEL && "text-muted-foreground",
                    faded && "opacity-50",
                  )}
                  style={{ width: LABEL_WIDTH }}
                >
                  {slotLabel(row.slot)}
                  <span className="ml-1.5 text-muted-foreground">
                    {row.groups.reduce((n, g) => n + g.members.length, 0)}
                  </span>
                </div>
                <div
                  className="relative flex-1"
                  style={{ height: Math.max(height, 26) }}
                >
                  {row.groups.map((group) =>
                    bar(ofGroup(group), row.lane.get(group.key) ?? 0),
                  )}
                </div>
              </div>
            )
          }

          const { plant } = row
          const isSelected = selectedPlant === plant.plant
          const slots = slotsByPlant.get(plant.plant) ?? []
          const trainCount = slots.filter(isTrainSlot).length
          const canExpand = trainCount > 0
          const outageBlock = row.lanes
            ? row.lanes * (LANE_HEIGHT + LANE_GAP) - LANE_GAP
            : 0
          const noticeTop =
            ROW_PADDING + outageBlock + (outageBlock ? NOTICE_GAP : 0)
          const noticeBlock = row.noticeLanes
            ? (outageBlock ? NOTICE_GAP : 0) +
              row.noticeLanes * (NOTICE_LANE_HEIGHT + LANE_GAP) -
              LANE_GAP
            : 0
          const height = outageBlock + noticeBlock + ROW_PADDING * 2
          const matchedCount = row.notices.filter(
            (m) => m.matches.length > 0,
          ).length
          return (
            <div
              key={`${plant.country}-${plant.plant}`}
              className={cn("flex border-b", isSelected && "bg-muted/50")}
            >
              <div
                className="flex shrink-0 items-start text-xs"
                style={{ width: LABEL_WIDTH }}
              >
                {canExpand ? (
                  <button
                    type="button"
                    aria-expanded={row.expanded}
                    aria-label={`${row.expanded ? "Collapse" : "Expand"} ${plant.plant} trains`}
                    onClick={() => toggle(plant.plant)}
                    className="mt-1 ml-1 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    {row.expanded ? (
                      <ChevronDown aria-hidden="true" className="size-3.5" />
                    ) : (
                      <ChevronRight aria-hidden="true" className="size-3.5" />
                    )}
                  </button>
                ) : (
                  <span className="ml-1 w-[22px] shrink-0" />
                )}
                <button
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => onSelectPlant(isSelected ? null : plant.plant)}
                  className="flex flex-1 items-start gap-2 py-1.5 pr-3 pl-1 text-left hover:bg-muted"
                  title={`${plant.plant}: ${plant.outages} outages. Click to list them below.`}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "mt-1 size-2 shrink-0 rounded-full",
                      plant.active_outages > 0
                        ? "bg-rose-500"
                        : "bg-transparent",
                    )}
                  />
                  <span className="flex-1">
                    <span className="block font-medium">{plant.plant}</span>
                    <span className="text-muted-foreground">
                      {plant.outages}{" "}
                      {plant.outages === 1 ? "outage" : "outages"}
                      {plant.active_outages > 0
                        ? `, ${plant.active_outages} now`
                        : ""}
                      {canExpand
                        ? ` · ${trainCount} ${trainCount === 1 ? "train" : "trains"}`
                        : ""}
                    </span>
                    {row.notices.length > 0 && (
                      <span className="block text-violet-600 dark:text-violet-400">
                        {row.notices.length}{" "}
                        {row.notices.length === 1 ? "notice" : "notices"}
                        {matchedCount > 0
                          ? `, ${matchedCount} ${matchedCount === 1 ? "match" : "matches"}`
                          : ""}
                      </span>
                    )}
                  </span>
                </button>
              </div>
              <div
                className="relative flex-1"
                style={{ height: Math.max(height, 30) }}
              >
                {row.groups.map((group) =>
                  bar(ofGroup(group), row.lane.get(group.key) ?? 0),
                )}

                {row.notices.map((marker) => {
                  const laneTop =
                    noticeTop +
                    (row.noticeLane.get(marker.key) ?? 0) *
                      (NOTICE_LANE_HEIGHT + LANE_GAP)
                  const middle = laneTop + NOTICE_LANE_HEIGHT / 2
                  const isLinked = linked?.notices.has(marker.key) ?? false
                  const faded =
                    dimmed(isLinked) || (selectedPlant && !isSelected)
                  const matched = marker.matches.length > 0
                  const announcedMs = toMs(marker.announced)
                  const postedMs = toMs(marker.posted)
                  const periodStart = marker.start ? toMs(marker.start) : null
                  const periodEnd =
                    periodStart === null
                      ? null
                      : marker.end
                        ? toMs(marker.end) + DAY_MS
                        : periodStart + OPEN_NOTICE_DRAW_DAYS * DAY_MS
                  const spanStart =
                    periodStart === null ? null : Math.max(periodStart, start)
                  const spanEnd =
                    periodEnd === null ? null : Math.min(periodEnd, end)
                  const label = `${marker.notice.pipeline} notice for ${plant.plant}, announced ${marker.announced}${marker.start ? `, for ${marker.start}${marker.end ? ` to ${marker.end}` : " onwards"}` : ""}`
                  const pin = (ms: number, hollow: boolean, title: string) =>
                    ms >= start && ms <= end ? (
                      <button
                        type="button"
                        data-notice-key={marker.key}
                        aria-label={title}
                        onClick={() => onSelectPlant(plant.plant)}
                        className={cn(
                          "absolute z-[2] rotate-45 rounded-[1px] border border-violet-600 hover:z-10 hover:ring-2 hover:ring-foreground focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none dark:border-violet-400",
                          hollow
                            ? "bg-background"
                            : "bg-violet-600 dark:bg-violet-400",
                          isLinked && "ring-2 ring-violet-600",
                          faded && "opacity-30",
                        )}
                        style={{
                          left: `calc(${pct(ms)}% - ${PIN_PX / 2}px)`,
                          top: middle - PIN_PX / 2,
                          width: PIN_PX,
                          height: PIN_PX,
                        }}
                      />
                    ) : null
                  return (
                    <span key={marker.key}>
                      {periodStart !== null &&
                        announcedMs < periodStart &&
                        periodStart > start && (
                          <span
                            aria-hidden="true"
                            className={cn(
                              "pointer-events-none absolute border-t border-dotted border-violet-500",
                              faded && "opacity-30",
                            )}
                            style={{
                              left: `${pct(Math.max(announcedMs, start))}%`,
                              width: `${pct(periodStart) - pct(Math.max(announcedMs, start))}%`,
                              top: middle,
                            }}
                          />
                        )}
                      {spanStart !== null &&
                        spanEnd !== null &&
                        spanEnd > spanStart && (
                          <button
                            type="button"
                            data-notice-key={marker.key}
                            aria-label={label}
                            onClick={() => onSelectPlant(plant.plant)}
                            className={cn(
                              "absolute rounded-[2px] border border-violet-500 hover:z-10 hover:ring-2 hover:ring-foreground focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none",
                              matched ? "bg-violet-500/45" : "bg-violet-500/15",
                              isLinked && "z-10 ring-2 ring-violet-600",
                              faded && "opacity-30",
                            )}
                            style={{
                              left: `${pct(spanStart)}%`,
                              width: `${pct(spanEnd) - pct(spanStart)}%`,
                              minWidth: MIN_BAR_PX,
                              top: laneTop,
                              height: NOTICE_LANE_HEIGHT,
                              // No end date in the notice: the span fades out.
                              ...(marker.end
                                ? {}
                                : {
                                    maskImage:
                                      "linear-gradient(to right, black 40%, transparent)",
                                    WebkitMaskImage:
                                      "linear-gradient(to right, black 40%, transparent)",
                                  }),
                            }}
                          />
                        )}
                      {pin(announcedMs, false, `${label}; announced`)}
                      {postedMs !== announcedMs &&
                        pin(
                          postedMs,
                          true,
                          `${label}; latest revision posted ${marker.posted}`,
                        )}
                    </span>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
    )
  }, [
    plants,
    notices,
    from,
    to,
    today,
    selectedPlant,
    onSelectPlant,
    selected,
    onSelect,
    outageNotices,
    outageById,
    groupsByPlant,
    groupsBySlot,
    slotsByPlant,
    linked,
    expanded,
    expandable,
    allExpanded,
    toggle,
  ])

  const targetAt = (target: EventTarget): Target | null => {
    const element = (target as HTMLElement).closest?.(
      "[data-outage-id],[data-group-key],[data-notice-key]",
    )
    if (!element) return null
    const outageId = element.getAttribute("data-outage-id")
    if (outageId) {
      const outage = outageById.get(outageId)
      return outage ? { kind: "outage", outage } : null
    }
    const groupKey = element.getAttribute("data-group-key")
    if (groupKey) {
      const group = groupByKey.get(groupKey)
      return group ? { kind: "group", group } : null
    }
    const marker = noticeByKey.get(
      element.getAttribute("data-notice-key") ?? "",
    )
    return marker ? { kind: "notice", marker } : null
  }

  const onOver = (e: MouseEvent) => {
    const target = targetAt(e.target)
    if (!target) {
      setHover(null)
      return
    }
    setHover((current) =>
      current?.by === "mouse" && targetKey(current) === targetKey(target)
        ? current
        : { ...target, x: e.clientX, y: e.clientY, by: "mouse" },
    )
  }
  const onMove = (e: MouseEvent) =>
    setHover((current) =>
      current ? { ...current, x: e.clientX, y: e.clientY } : current,
    )
  const onFocus = (e: FocusEvent) => {
    const target = targetAt(e.target)
    if (!target) return
    const box = (e.target as HTMLElement).getBoundingClientRect()
    setHover({ ...target, x: box.left, y: box.bottom, by: "focus" })
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: hover and focus are delegated from the bars inside, which are real buttons; this wrapper takes no input of its own
    <div
      className="max-h-[72vh] overflow-auto rounded-lg border"
      onMouseOver={onOver}
      onMouseMove={onMove}
      onMouseLeave={() => setHover(null)}
      onFocus={onFocus}
      onBlur={() => setHover(null)}
      onScroll={() =>
        setHover((current) => (current?.by === "mouse" ? null : current))
      }
    >
      {chart}
      {hover?.kind === "outage" && (
        <OutageTooltip
          outage={hover.outage}
          notices={outageNotices.get(hover.outage.id)?.length ?? 0}
          x={hover.x}
          y={hover.y}
        />
      )}
      {hover?.kind === "group" && (
        <GroupTooltip group={hover.group} x={hover.x} y={hover.y} />
      )}
      {hover?.kind === "notice" && (
        <NoticeTooltip
          marker={hover.marker}
          outages={hover.marker.matches
            .map((id) => outageById.get(id))
            .filter((outage): outage is Outage => outage !== undefined)}
          x={hover.x}
          y={hover.y}
        />
      )}
    </div>
  )
}
