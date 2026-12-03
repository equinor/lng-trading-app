import { createPortal } from "react-dom"

import type { OutageEvent } from "@/features/plant_outages/api"
import {
  formatNumber,
  formatPeriod,
  TYPE_LABEL,
  TYPE_TEXT,
} from "@/features/plant_outages/utils"

const WIDTH = 380
const EDGE = 8

type Props = {
  event: OutageEvent
  /** Where to anchor it, in viewport pixels: the pointer, or the bottom of a focused bar. */
  x: number
  y: number
}

/**
 * The hovered or focused outage, floating next to it. It is positioned over the page instead of
 * taking space in it, so showing it never moves the bars underneath the pointer, and it does not
 * catch the pointer itself.
 */
export function EventTooltip({ event, x, y }: Props) {
  const left = Math.max(
    EDGE,
    Math.min(x + 16, window.innerWidth - WIDTH - EDGE),
  )
  // Near the bottom of the screen it opens upwards, so it is never cut off.
  const above = y > window.innerHeight * 0.6

  return createPortal(
    <div
      role="tooltip"
      className="pointer-events-none fixed z-50 rounded-lg border bg-popover p-3 text-xs text-popover-foreground shadow-lg"
      style={{
        left,
        top: above ? y - 14 : y + 18,
        width: WIDTH,
        transform: above ? "translateY(-100%)" : undefined,
      }}
    >
      <p className="text-sm font-medium">
        {event.plant}
        {event.train ? ` · ${event.train}` : ""}
        <span className="ml-2 text-xs font-normal text-muted-foreground">
          {event.country}
        </span>
      </p>
      <p className="mt-1">
        <span className={TYPE_TEXT[event.outage_type]}>
          {TYPE_LABEL[event.outage_type]}
        </span>
        {" · "}
        {event.source}
        {event.confidence ? ` (${event.confidence})` : ""}
      </p>
      <p>
        {formatPeriod(event)}
        {event.duration_days !== null ? ` · ${event.duration_days} days` : ""}
        {event.date_precision === "month" ? " · dates are to the month" : ""}
      </p>
      <p className="text-muted-foreground">
        {event.offline_mmtpa !== null
          ? `Offline ${formatNumber(event.offline_mmtpa)} mmtpa`
          : "Offline capacity not given"}
        {event.total_mmtpa !== null
          ? ` of ${formatNumber(event.total_mmtpa)} mmtpa`
          : ""}
        {event.lost_mt !== null
          ? ` · ${formatNumber(event.lost_mt, 3)} Mt lost over the whole event`
          : ""}
      </p>
      {event.comment && (
        <p className="mt-1 line-clamp-4 text-muted-foreground">
          {event.comment}
        </p>
      )}
    </div>,
    document.body,
  )
}
