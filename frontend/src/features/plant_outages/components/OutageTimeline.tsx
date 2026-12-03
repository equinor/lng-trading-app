import { type FocusEvent, type MouseEvent, useMemo, useState } from "react"

import type { OutageEvent, PlantRow } from "@/features/plant_outages/api"
import { EventTooltip } from "@/features/plant_outages/components/EventTooltip"
import {
  axisTicks,
  formatPeriod,
  LANE_GAP,
  LANE_HEIGHT,
  packLanes,
  TYPE_BAR,
  TYPE_LABEL,
  toMs,
} from "@/features/plant_outages/utils"
import { cn } from "@/lib/utils"

const LABEL_WIDTH = 210
const HEADER_HEIGHT = 28
const ROW_PADDING = 5
const DAY_MS = 86_400_000
// A one-day event on a long period would be under a pixel wide; this keeps it hoverable.
const MIN_BAR_PX = 5

type Props = {
  plants: PlantRow[]
  events: OutageEvent[]
  /** First and last day shown (YYYY-MM-DD). */
  from: string
  to: string
  today: string
  selected: string | null
  onSelect: (plant: string | null) => void
}

type Row =
  | { kind: "country"; name: string; plants: number }
  | {
      kind: "plant"
      plant: PlantRow
      events: OutageEvent[]
      lane: Map<string, number>
      lanes: number
    }

type Hover = {
  event: OutageEvent
  x: number
  y: number
  /** A tooltip from the pointer goes away on scroll; one from the keyboard stays with its bar. */
  by: "mouse" | "focus"
}

/**
 * One row per plant, grouped by country, on a shared time axis. Each source has its own lanes in
 * the row (top to bottom as the sources are listed on the plant), so reports of the same outage
 * from different sources sit under each other instead of on top of each other.
 *
 * Hovering is handled once on the whole chart rather than on every bar, and the bars are built
 * only when the data changes, so moving the pointer only redraws the tooltip.
 */
export function OutageTimeline({
  plants,
  events,
  from,
  to,
  today,
  selected,
  onSelect,
}: Props) {
  const [hover, setHover] = useState<Hover | null>(null)

  const chart = useMemo(() => {
    const start = toMs(from)
    const end = toMs(to) + DAY_MS
    const span = Math.max(end - start, DAY_MS)
    const pct = (ms: number) => ((ms - start) / span) * 100
    const ticks = axisTicks(start, end)

    const byPlant = new Map<string, OutageEvent[]>()
    for (const event of events) {
      const list = byPlant.get(event.plant)
      if (list) list.push(event)
      else byPlant.set(event.plant, [event])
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
      const own = byPlant.get(plant.plant) ?? []
      const { lane, count } = packLanes(own, plant.sources)
      rows.push({ kind: "plant", plant, events: own, lane, lanes: count })
    }

    const todayMs = toMs(today)
    const showToday = todayMs >= start && todayMs <= end

    return (
      <div className="relative min-w-[900px]">
        <div
          className="sticky top-0 z-20 flex border-b bg-background"
          style={{ height: HEADER_HEIGHT }}
        >
          <div
            className="shrink-0 px-3 py-1.5 text-xs font-medium text-muted-foreground"
            style={{ width: LABEL_WIDTH }}
          >
            Plant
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
          const { plant } = row
          const isSelected = selected === plant.plant
          const height =
            row.lanes * (LANE_HEIGHT + LANE_GAP) - LANE_GAP + ROW_PADDING * 2
          return (
            <div
              key={`${plant.country}-${plant.plant}`}
              className={cn("flex border-b", isSelected && "bg-muted/50")}
            >
              <button
                type="button"
                aria-pressed={isSelected}
                onClick={() => onSelect(isSelected ? null : plant.plant)}
                className="flex shrink-0 items-start gap-2 px-3 py-1.5 text-left text-xs hover:bg-muted"
                style={{ width: LABEL_WIDTH }}
                title={`${plant.plant}: ${plant.events} events. Click to list them below.`}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "mt-1 size-2 shrink-0 rounded-full",
                    plant.active_events > 0 ? "bg-rose-500" : "bg-transparent",
                  )}
                />
                <span className="flex-1">
                  <span className="block font-medium">{plant.plant}</span>
                  <span className="text-muted-foreground">
                    {plant.events} {plant.events === 1 ? "event" : "events"}
                    {plant.active_events > 0
                      ? `, ${plant.active_events} now`
                      : ""}
                  </span>
                </span>
              </button>
              <div
                className="relative flex-1"
                style={{ height: Math.max(height, 30) }}
              >
                {row.events.map((event) => {
                  const barStart = Math.max(toMs(event.start), start)
                  const barEnd = Math.min(
                    event.end ? toMs(event.end) + DAY_MS : end,
                    end,
                  )
                  if (barEnd <= barStart) return null
                  const left = pct(barStart)
                  const width = pct(barEnd) - left
                  return (
                    <button
                      key={event.id}
                      type="button"
                      data-event-id={event.id}
                      aria-label={`${plant.plant}${event.train ? `, ${event.train}` : ""}, ${event.source}, ${TYPE_LABEL[event.outage_type]}, ${formatPeriod(event)}`}
                      onClick={() => onSelect(plant.plant)}
                      className={cn(
                        "absolute rounded-[2px] hover:z-10 hover:ring-2 hover:ring-foreground focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none",
                        TYPE_BAR[event.outage_type],
                        selected && !isSelected && "opacity-35",
                      )}
                      style={{
                        left: `${left}%`,
                        width: `${width}%`,
                        minWidth: MIN_BAR_PX,
                        top:
                          ROW_PADDING +
                          (row.lane.get(event.id) ?? 0) *
                            (LANE_HEIGHT + LANE_GAP),
                        height: LANE_HEIGHT,
                        // Open-ended events fade out to the right: no return date is known.
                        ...(event.open_ended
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
                })}
              </div>
            </div>
          )
        })}
      </div>
    )
  }, [plants, events, from, to, today, selected, onSelect])

  const byId = useMemo(
    () => new Map(events.map((event) => [event.id, event])),
    [events],
  )
  const eventAt = (target: EventTarget) => {
    const bar = (target as HTMLElement).closest?.("[data-event-id]")
    return bar
      ? (byId.get(bar.getAttribute("data-event-id") ?? "") ?? null)
      : null
  }

  const onOver = (e: MouseEvent) => {
    const event = eventAt(e.target)
    setHover(event ? { event, x: e.clientX, y: e.clientY, by: "mouse" } : null)
  }
  const onMove = (e: MouseEvent) =>
    setHover((current) =>
      current ? { ...current, x: e.clientX, y: e.clientY } : current,
    )
  const onFocus = (e: FocusEvent) => {
    const event = eventAt(e.target)
    if (!event) return
    const box = (e.target as HTMLElement).getBoundingClientRect()
    setHover({ event, x: box.left, y: box.bottom, by: "focus" })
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
      {hover && <EventTooltip event={hover.event} x={hover.x} y={hover.y} />}
    </div>
  )
}
