import { createPortal } from "react-dom"

import type { Outage } from "@/features/plant_outages/api"
import {
  formatDays,
  formatPeriod,
  type OutageGroup,
  outageLabel,
  PRECISION_LABEL,
  TYPE_LABEL,
  TYPE_TEXT,
} from "@/features/plant_outages/utils"

const WIDTH = 320
const EDGE = 8

type Props = {
  outage: Outage
  /** How many pipeline notices line up with it. */
  notices: number
  /** Where to anchor it, in viewport pixels: the pointer, or the bottom of a focused bar. */
  x: number
  y: number
}

/**
 * A short card for the hovered or focused outage. What each source says is kept for the details
 * panel, which opens on click; here there is only what the bar itself stands for.
 */
export function OutageTooltip({ outage, notices, x, y }: Props) {
  const left = Math.max(
    EDGE,
    Math.min(x + 16, window.innerWidth - WIDTH - EDGE),
  )
  // Near the bottom of the screen it opens upwards, so it is never cut off.
  const above = y > window.innerHeight * 0.6
  const sources = outage.sources.length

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
        {outage.plant}
        <span className="ml-2 text-xs font-normal text-muted-foreground">
          {outageLabel(outage)}
        </span>
      </p>
      <p className="mt-1">
        <span className={TYPE_TEXT[outage.outage_type]}>
          {TYPE_LABEL[outage.outage_type]}
        </span>
        {outage.types_disagree ? " (sources differ)" : ""}
        {" · "}
        {formatPeriod(outage)}
        {outage.duration_days !== null
          ? ` · ${formatDays(outage.duration_days)}`
          : ""}
      </p>
      <p className="text-muted-foreground">
        Dates {PRECISION_LABEL[outage.date_precision]}
        {" · "}
        {sources} {sources === 1 ? "source" : "sources"}
        {notices > 0
          ? ` · ${notices} pipeline ${notices === 1 ? "notice" : "notices"}`
          : ""}
      </p>
      <p className="mt-1 text-muted-foreground">Click for details</p>
    </div>,
    document.body,
  )
}

/** A short card for a hovered plant-level bar that stands for several outages. */
export function GroupTooltip({
  group,
  x,
  y,
}: {
  group: OutageGroup
  x: number
  y: number
}) {
  const left = Math.max(
    EDGE,
    Math.min(x + 16, window.innerWidth - WIDTH - EDGE),
  )
  const above = y > window.innerHeight * 0.6
  const trains = [...new Set(group.members.map((m) => outageLabel(m)))].join(
    ", ",
  )
  const sources = new Set(group.members.flatMap((m) => m.sources)).size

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
        {group.plant}
        <span className="ml-2 text-xs font-normal text-muted-foreground">
          {group.members.length} outages
        </span>
      </p>
      <p className="mt-1">
        <span className={TYPE_TEXT[group.outage_type]}>
          {TYPE_LABEL[group.outage_type]}
        </span>
        {" · "}
        {formatPeriod(group)}
      </p>
      <p className="text-muted-foreground">
        {trains}
        {" · "}
        {sources} {sources === 1 ? "source" : "sources"}
        {group.month_only ? " · dates to the month only" : ""}
      </p>
      <p className="mt-1 text-muted-foreground">
        Click to list them, or expand the plant to see each train
      </p>
    </div>,
    document.body,
  )
}
