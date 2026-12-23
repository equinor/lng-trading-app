import { createPortal } from "react-dom"

import type { Outage } from "@/features/plant_outages/api"
import {
  EVENT_TYPE_LABEL,
  formatLead,
  type NoticeMarker,
  SCOPE_LABEL,
} from "@/features/plant_outages/notices"
import {
  formatDate,
  formatNumber,
  formatPeriod,
  outageLabel,
  TYPE_LABEL,
  TYPE_TEXT,
} from "@/features/plant_outages/utils"

const WIDTH = 400
const EDGE = 8

type Props = {
  marker: NoticeMarker
  /** Outages the notice lines up with. */
  outages: Outage[]
  x: number
  y: number
}

/** The hovered or focused pipeline notice, floating next to it like the outage tooltip. */
export function NoticeTooltip({ marker, outages, x, y }: Props) {
  const { notice } = marker
  const left = Math.max(
    EDGE,
    Math.min(x + 16, window.innerWidth - WIDTH - EDGE),
  )
  const above = y > window.innerHeight * 0.6
  // The dates the notice gave when it was first posted, if later revisions moved them.
  const original = notice.postings[0]
  const moved =
    notice.revisions > 0 &&
    (original.start !== notice.start || original.end !== notice.end)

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
        <span className="text-violet-600 dark:text-violet-400">
          {notice.pipeline}
        </span>
        {" notice · "}
        {marker.plant}
        {notice.point && (
          <span className="ml-2 text-xs font-normal text-muted-foreground">
            {notice.point}
          </span>
        )}
      </p>
      <p className="mt-1">
        {notice.event_type ? EVENT_TYPE_LABEL[notice.event_type] : "Notice"}
        {" · "}
        {SCOPE_LABEL[notice.impact_scope] ?? notice.impact_scope}
        {/* "announced" is what the date line already says */}
        {notice.status && notice.status !== "announced"
          ? ` · ${notice.status.replace("_", " ")}`
          : ""}
        {notice.capacity_bcfd !== null
          ? ` · ${formatNumber(notice.capacity_bcfd, 2)} bcf/d ${notice.capacity_kind ?? ""}`.trimEnd()
          : ""}
      </p>
      <p>
        <span className="text-muted-foreground">Announced </span>
        {formatDate(marker.announced)}
        {marker.start ? (
          <>
            <span className="text-muted-foreground"> · for </span>
            {formatDate(marker.start)}
            {marker.end
              ? ` to ${formatDate(marker.end)}`
              : notice.end_date_source === "open_ended"
                ? " onwards (no end given)"
                : " onwards"}
            {marker.leadDays !== null
              ? ` · ${formatLead(marker.leadDays)}`
              : ""}
          </>
        ) : (
          <span className="text-muted-foreground"> · no dates extracted</span>
        )}
      </p>
      {notice.revisions > 0 && (
        <p className="text-muted-foreground">
          Revised {notice.revisions}×, latest {formatDate(marker.posted)}
          {moved && original.start
            ? ` · first given as ${formatDate(original.start)}${original.end ? ` to ${formatDate(original.end)}` : ""}`
            : ""}
        </p>
      )}
      {notice.subject && <p className="mt-1 font-medium">{notice.subject}</p>}
      {notice.summary && (
        <p className="mt-0.5 line-clamp-5 text-muted-foreground">
          {notice.summary}
        </p>
      )}
      <div className="mt-2 border-t pt-2">
        {outages.length === 0 ? (
          <p className="text-muted-foreground">
            No reported outage lines up with these dates
          </p>
        ) : (
          <>
            <p className="font-medium">
              Lines up with {outages.length}{" "}
              {outages.length === 1 ? "outage" : "outages"}
            </p>
            {outages.slice(0, 4).map((outage) => (
              <p key={outage.id} className="mt-0.5">
                {outageLabel(outage)}
                {" · "}
                <span className={TYPE_TEXT[outage.outage_type]}>
                  {TYPE_LABEL[outage.outage_type]}
                </span>
                {" · "}
                {formatPeriod(outage)}
                <span className="text-muted-foreground">
                  {" "}
                  · {outage.sources.join(", ")}
                </span>
              </p>
            ))}
            {outages.length > 4 && (
              <p className="text-muted-foreground">
                and {outages.length - 4} more
              </p>
            )}
          </>
        )}
      </div>
    </div>,
    document.body,
  )
}
