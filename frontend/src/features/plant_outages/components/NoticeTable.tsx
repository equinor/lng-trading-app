import { useMemo } from "react"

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
  outageLabel,
  TYPE_LABEL,
  TYPE_TEXT,
} from "@/features/plant_outages/utils"

const LIMIT = 300

type Props = {
  markers: NoticeMarker[]
  outages: Outage[]
}

/** The pipeline notices on the timeline, soonest period first, with the outages they line up with. */
export function NoticeTable({ markers, outages }: Props) {
  const byId = useMemo(
    () => new Map(outages.map((outage) => [outage.id, outage])),
    [outages],
  )
  const sorted = useMemo(
    () =>
      [...markers]
        .sort((a, b) =>
          (b.start ?? b.announced).localeCompare(a.start ?? a.announced),
        )
        .slice(0, LIMIT),
    [markers],
  )

  return (
    <div>
      <div className="max-h-[480px] overflow-auto rounded-lg border">
        <table className="w-full text-xs" aria-label="Pipeline notices">
          <thead className="sticky top-0 bg-muted text-muted-foreground">
            <tr className="border-b">
              {[
                "Plant",
                "Pipeline",
                "Type",
                "Scope",
                "Announced",
                "For",
                "Lead",
                "Latest post",
                "Capacity",
                "Lines up with",
                "Summary",
              ].map((label) => (
                <th
                  key={label}
                  scope="col"
                  className="px-3 py-1.5 text-left font-medium whitespace-nowrap"
                >
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((marker) => {
              const { notice } = marker
              const matched = marker.matches
                .map((id) => byId.get(id))
                .filter((outage): outage is Outage => outage !== undefined)
              return (
                <tr
                  key={marker.key}
                  className="border-b align-top last:border-0 hover:bg-muted/50"
                >
                  <td className="px-3 py-1.5 whitespace-nowrap">
                    {marker.plant}
                  </td>
                  <td className="px-3 py-1.5 whitespace-nowrap">
                    <span className="font-medium">{notice.pipeline}</span>
                    {notice.point && (
                      <span className="block max-w-[160px] truncate text-muted-foreground">
                        {notice.point}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-1.5 whitespace-nowrap">
                    {notice.event_type
                      ? EVENT_TYPE_LABEL[notice.event_type]
                      : ""}
                    {notice.status && (
                      <span className="block text-muted-foreground">
                        {notice.status.replace("_", " ")}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-1.5 whitespace-nowrap">
                    {SCOPE_LABEL[notice.impact_scope] ?? notice.impact_scope}
                  </td>
                  <td className="px-3 py-1.5 whitespace-nowrap">
                    {formatDate(marker.announced)}
                  </td>
                  <td className="px-3 py-1.5 whitespace-nowrap">
                    {marker.start ? (
                      <>
                        {formatDate(marker.start)}
                        {marker.end
                          ? ` – ${formatDate(marker.end)}`
                          : " onwards"}
                      </>
                    ) : (
                      <span className="text-muted-foreground">no dates</span>
                    )}
                  </td>
                  <td className="px-3 py-1.5 whitespace-nowrap tabular-nums">
                    {formatLead(marker.leadDays)}
                  </td>
                  <td className="px-3 py-1.5 whitespace-nowrap">
                    {formatDate(marker.posted)}
                    {notice.revisions > 0 && (
                      <span className="block text-muted-foreground">
                        {notice.revisions}{" "}
                        {notice.revisions === 1 ? "revision" : "revisions"}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-1.5 whitespace-nowrap tabular-nums">
                    {notice.capacity_bcfd !== null
                      ? `${formatNumber(notice.capacity_bcfd, 2)} bcf/d`
                      : ""}
                    {notice.capacity_kind && notice.capacity_bcfd !== null && (
                      <span className="block text-muted-foreground">
                        {notice.capacity_kind.replace("_", " ")}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-1.5 whitespace-nowrap">
                    {matched.length === 0 ? (
                      <span className="text-muted-foreground">—</span>
                    ) : (
                      matched.slice(0, 3).map((outage) => (
                        <span key={outage.id} className="block">
                          {outageLabel(outage)}{" "}
                          <span className={TYPE_TEXT[outage.outage_type]}>
                            {TYPE_LABEL[outage.outage_type].toLowerCase()}
                          </span>{" "}
                          {formatDate(outage.start)}
                          {outage.end ? ` – ${formatDate(outage.end)}` : ""}
                          <span className="text-muted-foreground">
                            {" "}
                            ({outage.sources.join(", ")})
                          </span>
                        </span>
                      ))
                    )}
                    {matched.length > 3 && (
                      <span className="block text-muted-foreground">
                        and {matched.length - 3} more
                      </span>
                    )}
                  </td>
                  <td
                    className="max-w-md px-3 py-1.5 text-muted-foreground"
                    title={notice.summary ?? notice.subject ?? undefined}
                  >
                    <span className="line-clamp-2">
                      {notice.summary ?? notice.subject}
                    </span>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {markers.length > LIMIT && (
        <p className="mt-2 text-xs text-muted-foreground">
          Showing the first {LIMIT} of {markers.length} notices. Narrow the
          period or scope, or click a plant, to see the rest.
        </p>
      )}
    </div>
  )
}
