import { X } from "lucide-react"

import { Button } from "@/components/ui/button"
import type { Outage, SourceReport } from "@/features/plant_outages/api"
import { formatLead, type NoticeMarker } from "@/features/plant_outages/notices"
import {
  formatDate,
  formatDays,
  formatNumber,
  formatPeriod,
  outageLabel,
  PRECISION_LABEL,
  SOURCE_ORDER,
  sourceBadge,
  TRAIN_BASIS_NOTE,
  TYPE_LABEL,
  TYPE_TEXT,
} from "@/features/plant_outages/utils"
import { cn } from "@/lib/utils"

type Props = {
  /** The outages behind one bar (or one table row), oldest first. */
  outages: Outage[]
  /** Pipeline notices that line up with each outage, by outage id. */
  notices: Map<string, NoticeMarker[]>
  onClose: () => void
}

function periodOf(outages: Outage[]) {
  const start = outages.reduce(
    (min, o) => (o.start < min ? o.start : min),
    outages[0].start,
  )
  const end = outages.some((o) => o.end === null)
    ? null
    : outages.reduce<string>(
        (max, o) => ((o.end as string) > max ? (o.end as string) : max),
        outages[0].end as string,
      )
  return { start, end, open_ended: outages.some((o) => o.open_ended) }
}

/** One source's cell in the matrix: its dates, type and figure for the outage. */
function ReportCell({ report }: { report: SourceReport }) {
  const sameDay = report.end === report.start
  return (
    <div className="flex flex-col gap-0.5">
      <span className="whitespace-nowrap">
        <span
          aria-hidden="true"
          className={cn(
            "mr-1 inline-block size-2 rounded-full align-middle",
            report.outage_type === "planned" ? "bg-sky-500" : "bg-rose-500",
          )}
        />
        {formatDate(report.start)}
        {sameDay ? "" : report.end ? ` – ${formatDate(report.end)}` : " – open"}
        {report.duration_days !== null && !sameDay
          ? ` · ${formatDays(report.duration_days)}`
          : ""}
      </span>
      <span className="text-muted-foreground">
        {report.offline_mmtpa !== null
          ? `${formatNumber(report.offline_mmtpa)} mmtpa${report.total_mmtpa !== null ? ` of ${formatNumber(report.total_mmtpa)}` : ""}`
          : "capacity not given"}
        {report.lost_mt !== null
          ? ` · ${formatNumber(report.lost_mt, 3)} Mt lost`
          : ""}
        {report.confidence ? ` · ${report.confidence}` : ""}
      </span>
      {(report.date_precision && report.date_precision !== "day") ||
      (report.train_basis && report.train_basis !== "source") ? (
        <span className="text-muted-foreground">
          {report.date_precision && report.date_precision !== "day"
            ? report.date_precision === "month"
              ? "dates to the month only"
              : "dates from the comment"
            : ""}
          {report.train_basis && report.train_basis !== "source"
            ? `${report.date_precision && report.date_precision !== "day" ? " · " : ""}train ${report.train_basis.replace("_", " ")}`
            : ""}
        </span>
      ) : null}
      {report.train && (
        <span className="text-muted-foreground">as "{report.train}"</span>
      )}
      {report.comment && <span>{report.comment}</span>}
      {report.attribution_note && (
        <span className="text-muted-foreground italic">
          {report.attribution_note}
        </span>
      )}
    </div>
  )
}

/**
 * A source's many reports in one outage, summarised: WoodMac's monthly figures across trains
 * and months. The month-by-train figures open on demand.
 */
function MonthlyCell({ reports }: { reports: SourceReport[] }) {
  const sorted = [...reports].sort(
    (a, b) =>
      a.start.localeCompare(b.start) ||
      (a.train ?? "").localeCompare(b.train ?? ""),
  )
  const first = sorted[0]
  const last = sorted[sorted.length - 1]
  const months = new Set(sorted.map((r) => r.start.slice(0, 7))).size
  const trains = [...new Set(sorted.map((r) => r.train).filter(Boolean))]
  const total = sorted.reduce((sum, r) => sum + (r.offline_mmtpa ?? 0), 0)
  const lost = sorted.reduce((sum, r) => sum + (r.lost_mt ?? 0), 0)
  const types = new Set(sorted.map((r) => r.outage_type))
  const byMonth = new Map<string, SourceReport[]>()
  for (const r of sorted) {
    const key = r.start.slice(0, 7)
    const list = byMonth.get(key)
    if (list) list.push(r)
    else byMonth.set(key, [r])
  }
  return (
    <div className="flex flex-col gap-0.5">
      <span className="whitespace-nowrap">
        {[...types].map((type) => (
          <span
            key={type}
            aria-hidden="true"
            className={cn(
              "mr-1 inline-block size-2 rounded-full align-middle",
              type === "planned" ? "bg-sky-500" : "bg-rose-500",
            )}
          />
        ))}
        {formatDate(first.start)} – {last.end ? formatDate(last.end) : "open"}
        {` · ${months} ${months === 1 ? "month" : "months"}`}
      </span>
      <span className="text-muted-foreground">
        {trains.length > 1
          ? `${trains.length} trains · `
          : trains.length === 1
            ? `${trains[0]} · `
            : ""}
        {formatNumber(total)} mmtpa summed over the months
        {lost > 0 ? ` · ${formatNumber(lost, 2)} Mt lost` : ""}
        {" · dates to the month only"}
      </span>
      {first.comment && <span>{first.comment}</span>}
      {first.attribution_note && (
        <span className="text-muted-foreground italic">
          {first.attribution_note}
        </span>
      )}
      <details className="mt-1">
        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
          Month by month ({sorted.length} figures)
        </summary>
        <table className="mt-1 text-[11px]">
          <tbody>
            {[...byMonth.entries()].map(([month, rows]) => (
              <tr key={month} className="align-top">
                <td className="pr-2 whitespace-nowrap text-muted-foreground">
                  {formatDate(`${month}-01`).slice(3)}
                </td>
                <td>
                  {rows.map((r) => (
                    <span key={r.event_id} className="mr-2 whitespace-nowrap">
                      {r.train ? (
                        <span className="text-muted-foreground">
                          {r.train.replace(
                            /^.*?(T(?:rain)?\s*\d+).*$/i,
                            "$1",
                          )}{" "}
                        </span>
                      ) : null}
                      {r.offline_mmtpa !== null
                        ? formatNumber(r.offline_mmtpa)
                        : "—"}
                    </span>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  )
}

/**
 * Everything behind a bar as a matrix: one row per outage, one column per source, so the
 * providers' accounts of the same outage sit side by side. Rows that share a parent (one
 * plant-level event in the source matching) are boxed together. Pipeline notices that line up
 * with any of the outages are listed underneath.
 */
export function OutageDetails({ outages, notices, onClose }: Props) {
  const first = outages[0]
  const period = periodOf(outages)
  const sources = SOURCE_ORDER.filter((name) =>
    outages.some((o) => o.sources.includes(name)),
  )
  // Rows in parent order (parents by their earliest outage), then by start within a parent.
  const parentStart = new Map<string, string>()
  for (const o of outages) {
    const current = parentStart.get(o.parent_id)
    if (current === undefined || o.start < current)
      parentStart.set(o.parent_id, o.start)
  }
  const rows = [...outages].sort((a, b) => {
    const byParent = (parentStart.get(a.parent_id) ?? "").localeCompare(
      parentStart.get(b.parent_id) ?? "",
    )
    if (byParent !== 0) return byParent
    if (a.parent_id !== b.parent_id)
      return a.parent_id.localeCompare(b.parent_id)
    return a.start.localeCompare(b.start)
  })
  const parentsWithSeveral = new Set(
    [...parentStart.keys()].filter(
      (id) => outages.filter((o) => o.parent_id === id).length > 1,
    ),
  )
  const matched = rows.flatMap((o) =>
    (notices.get(o.id) ?? []).map((marker) => ({ outage: o, marker })),
  )

  return (
    <aside
      aria-label="Outage details"
      className="flex min-w-0 flex-col rounded-lg border bg-card p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">
            {outages.length === 1
              ? "Outage details"
              : `${outages.length} outages in this period`}
          </h2>
          <p className="text-sm text-muted-foreground">
            {first.plant} · {first.country} · {formatPeriod(period)}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Close details"
          onClick={onClose}
          className="-mt-1 -mr-2 size-8"
        >
          <X aria-hidden="true" className="size-4" />
        </Button>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        One row per outage, one column per source. A blank cell means that
        source did not report it.
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-xs" aria-label="Outages by source">
          <thead className="text-muted-foreground">
            <tr className="border-b">
              <th scope="col" className="py-1.5 pr-3 text-left font-medium">
                Outage
              </th>
              {sources.map((name) => {
                const badge = sourceBadge(name)
                return (
                  <th
                    key={name}
                    scope="col"
                    className="py-1.5 pr-3 text-left font-medium whitespace-nowrap"
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "mr-1.5 inline-flex size-4 items-center justify-center rounded-full text-[10px] font-semibold",
                        badge.className,
                      )}
                    >
                      {badge.initial}
                    </span>
                    {name}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((outage, index) => {
              const previous = rows[index - 1]
              const startsParent =
                parentsWithSeveral.has(outage.parent_id) &&
                (previous === undefined ||
                  previous.parent_id !== outage.parent_id)
              const endsParent =
                parentsWithSeveral.has(outage.parent_id) &&
                rows[index + 1]?.parent_id !== outage.parent_id
              const basisNote = outage.train_basis
                ? TRAIN_BASIS_NOTE[outage.train_basis]
                : undefined
              return (
                <tr
                  key={outage.id}
                  className={cn(
                    "border-b align-top last:border-0",
                    startsParent && "border-t-2 border-t-border",
                    endsParent && "border-b-2 border-b-border",
                    parentsWithSeveral.has(outage.parent_id) &&
                      !endsParent &&
                      "border-b-dashed",
                  )}
                >
                  <th
                    scope="row"
                    className="min-w-[140px] py-2 pr-3 text-left font-normal"
                  >
                    <span className="block font-medium">
                      {outageLabel(outage)}
                    </span>
                    <span
                      className={cn("block", TYPE_TEXT[outage.outage_type])}
                    >
                      {TYPE_LABEL[outage.outage_type]}
                      {outage.types_disagree ? "*" : ""}
                    </span>
                    <span className="block text-muted-foreground">
                      {formatDate(outage.start)}
                      {outage.end && outage.end !== outage.start
                        ? ` – ${formatDate(outage.end)}`
                        : ""}
                      {!outage.end ? " – open" : ""}
                      {outage.duration_days !== null &&
                      outage.end !== outage.start
                        ? ` · ${formatDays(outage.duration_days)}`
                        : ""}
                    </span>
                    <span className="block text-muted-foreground">
                      {outage.allocation
                        ? "WoodMac monthly allocation · "
                        : outage.date_precision !== "day"
                          ? `${PRECISION_LABEL[outage.date_precision]} · `
                          : ""}
                      {outage.active ? "under way now · " : ""}
                      {outage.offline_mmtpa !== null
                        ? `${formatNumber(outage.offline_mmtpa)} mmtpa offline${outage.allocation ? " (largest month)" : ""}`
                        : ""}
                    </span>
                    {basisNote && (
                      <span className="block text-muted-foreground">
                        {basisNote}
                      </span>
                    )}
                  </th>
                  {sources.map((name) => {
                    const reports = outage.reports.filter(
                      (r) => r.source === name,
                    )
                    return (
                      <td key={name} className="min-w-[170px] py-2 pr-3">
                        {reports.length === 0 ? (
                          <span className="text-muted-foreground/50">—</span>
                        ) : reports.length > 2 ? (
                          <MonthlyCell reports={reports} />
                        ) : (
                          <div className="flex flex-col gap-2">
                            {reports.map((report) => (
                              <ReportCell
                                key={report.event_id}
                                report={report}
                              />
                            ))}
                          </div>
                        )}
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {parentsWithSeveral.size > 0 && (
        <p className="mt-2 text-xs text-muted-foreground">
          Rows boxed together are one plant-level event in the source matching
          (for example an ESD test and the train it took down).
        </p>
      )}
      {rows.some((o) => o.types_disagree) && (
        <p className="mt-1 text-xs text-muted-foreground">
          * sources differ on planned vs unplanned
        </p>
      )}

      {matched.length > 0 && (
        <>
          <h3 className="mt-4 text-sm font-semibold text-violet-600 dark:text-violet-400">
            Pipeline notices{" "}
            <span className="font-normal text-muted-foreground">
              ({matched.length})
            </span>
          </h3>
          <ul className="divide-y text-xs">
            {matched.map(({ outage, marker }) => (
              <li key={`${outage.id}|${marker.key}`} className="py-2">
                <p className="text-sm font-medium">
                  {marker.notice.pipeline}
                  {marker.notice.point && (
                    <span className="ml-2 font-normal text-muted-foreground">
                      {marker.notice.point}
                    </span>
                  )}
                  {outages.length > 1 && (
                    <span className="ml-2 font-normal text-muted-foreground">
                      · lines up with {outageLabel(outage)}{" "}
                      {formatDate(outage.start)}
                    </span>
                  )}
                </p>
                <p>
                  Announced {formatDate(marker.announced)}
                  {marker.start
                    ? ` · for ${formatDate(marker.start)}${marker.end ? ` to ${formatDate(marker.end)}` : " onwards"}`
                    : ""}
                  {marker.leadDays !== null
                    ? ` · ${formatLead(marker.leadDays)}`
                    : ""}
                  {marker.notice.revisions > 0
                    ? ` · revised ${marker.notice.revisions}×`
                    : ""}
                </p>
                {marker.notice.summary && (
                  <p className="mt-0.5 text-muted-foreground">
                    {marker.notice.summary}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </aside>
  )
}
