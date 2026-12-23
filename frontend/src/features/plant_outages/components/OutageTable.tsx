import { ArrowDown, ArrowUp } from "lucide-react"
import { useMemo, useState } from "react"

import type { Outage } from "@/features/plant_outages/api"
import { formatLead, type NoticeMarker } from "@/features/plant_outages/notices"
import {
  formatDate,
  formatNumber,
  outageLabel,
  TYPE_LABEL,
  TYPE_TEXT,
} from "@/features/plant_outages/utils"
import { cn } from "@/lib/utils"

const LIMIT = 500

type Key =
  | "plant"
  | "train"
  | "country"
  | "outage_type"
  | "start"
  | "end"
  | "duration_days"
  | "offline_mmtpa"
  | "sources"

const COLUMNS: { key: Key; label: string; numeric?: boolean }[] = [
  { key: "plant", label: "Plant" },
  { key: "train", label: "Train" },
  { key: "country", label: "Country" },
  { key: "outage_type", label: "Type" },
  { key: "start", label: "Start" },
  { key: "end", label: "End" },
  { key: "duration_days", label: "Days", numeric: true },
  { key: "offline_mmtpa", label: "Offline (mmtpa)", numeric: true },
  { key: "sources", label: "Sources", numeric: true },
]

type Props = {
  outages: Outage[]
  /** Pipeline notices that line up with each outage; omit to leave the column out. */
  outageNotices?: Map<string, NoticeMarker[]>
  /** Plants with pipeline notice coverage, where an empty cell means "none posted". */
  covered?: Set<string>
  selected: string | null
  onSelect: (id: string | null) => void
}

function value(outage: Outage, key: Key): string | number | null {
  if (key === "sources") return outage.sources.length
  return outage[key]
}

function compare(a: Outage, b: Outage, key: Key) {
  const x = value(a, key)
  const y = value(b, key)
  // Missing values sort last whichever way the column is sorted.
  if (x === null && y === null) return 0
  if (x === null) return 1
  if (y === null) return -1
  if (typeof x === "number" && typeof y === "number") return x - y
  return String(x).localeCompare(String(y))
}

/** The outages behind the timeline, newest first until a column is clicked. */
export function OutageTable({
  outages,
  outageNotices,
  covered,
  selected,
  onSelect,
}: Props) {
  const [sort, setSort] = useState<{ key: Key; descending: boolean }>({
    key: "start",
    descending: true,
  })

  const sorted = useMemo(() => {
    const out = [...outages].sort((a, b) => {
      const nullsLast =
        (value(a, sort.key) === null ? 1 : 0) -
        (value(b, sort.key) === null ? 1 : 0)
      if (nullsLast !== 0) return nullsLast
      const result = compare(a, b, sort.key)
      return sort.descending ? -result : result
    })
    return out.slice(0, LIMIT)
  }, [outages, sort])

  const click = (key: Key) =>
    setSort((current) =>
      current.key === key
        ? { key, descending: !current.descending }
        : { key, descending: false },
    )

  return (
    <div>
      <div className="max-h-[480px] overflow-auto rounded-lg border">
        <table className="w-full text-xs" aria-label="Outages">
          <thead className="sticky top-0 bg-muted text-muted-foreground">
            <tr className="border-b">
              {COLUMNS.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  aria-sort={
                    sort.key === column.key
                      ? sort.descending
                        ? "descending"
                        : "ascending"
                      : "none"
                  }
                  className={`px-3 py-1.5 font-medium whitespace-nowrap ${column.numeric ? "text-right" : "text-left"}`}
                >
                  <button
                    type="button"
                    onClick={() => click(column.key)}
                    className="inline-flex items-center gap-1 hover:text-foreground"
                  >
                    {column.label}
                    {sort.key === column.key &&
                      (sort.descending ? (
                        <ArrowDown aria-hidden="true" className="size-3" />
                      ) : (
                        <ArrowUp aria-hidden="true" className="size-3" />
                      ))}
                  </button>
                </th>
              ))}
              <th scope="col" className="px-3 py-1.5 text-left font-medium">
                Comment
              </th>
              {outageNotices && (
                <th
                  scope="col"
                  className="px-3 py-1.5 text-left font-medium whitespace-nowrap"
                >
                  Pipeline notice
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {sorted.map((outage) => {
              const notices = outageNotices?.get(outage.id) ?? []
              const comment =
                outage.reports.find((r) => r.comment)?.comment ?? null
              const isSelected = selected === outage.id
              return (
                <tr
                  key={outage.id}
                  aria-selected={isSelected}
                  onClick={() => onSelect(isSelected ? null : outage.id)}
                  className={cn(
                    "cursor-pointer border-b align-top last:border-0 hover:bg-muted/50",
                    isSelected && "bg-muted",
                  )}
                >
                  <td className="px-3 py-1.5 whitespace-nowrap">
                    {outage.plant}
                  </td>
                  <td
                    className={cn(
                      "px-3 py-1.5 whitespace-nowrap",
                      !outage.train &&
                        !outage.plant_wide &&
                        "text-muted-foreground",
                    )}
                  >
                    {outageLabel(outage)}
                  </td>
                  <td className="px-3 py-1.5 whitespace-nowrap">
                    {outage.country}
                  </td>
                  <td
                    className={`px-3 py-1.5 whitespace-nowrap ${TYPE_TEXT[outage.outage_type]}`}
                  >
                    {TYPE_LABEL[outage.outage_type]}
                    {outage.types_disagree ? "*" : ""}
                  </td>
                  <td className="px-3 py-1.5 whitespace-nowrap">
                    {formatDate(outage.start)}
                  </td>
                  <td className="px-3 py-1.5 whitespace-nowrap">
                    {outage.end ? formatDate(outage.end) : "open"}
                    {outage.open_ended && outage.end ? " (open-ended)" : ""}
                    {outage.date_precision === "month" ? " (month)" : ""}
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums">
                    {outage.duration_days ?? ""}
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums">
                    {formatNumber(outage.offline_mmtpa)}
                  </td>
                  <td
                    className="px-3 py-1.5 text-right tabular-nums"
                    title={outage.sources.join(", ")}
                  >
                    {outage.sources.length}
                  </td>
                  <td
                    className="max-w-md px-3 py-1.5 text-muted-foreground"
                    title={comment ?? undefined}
                  >
                    <span className="line-clamp-2">{comment}</span>
                  </td>
                  {outageNotices && (
                    <td className="px-3 py-1.5 whitespace-nowrap">
                      {notices.length > 0 ? (
                        <>
                          {notices.slice(0, 2).map((marker) => (
                            <span key={marker.key} className="block">
                              <span className="font-medium text-violet-600 dark:text-violet-400">
                                {marker.notice.pipeline}
                              </span>
                              {` · announced ${formatDate(marker.announced)}`}
                              {marker.leadDays !== null
                                ? ` · ${formatLead(marker.leadDays)}`
                                : ""}
                            </span>
                          ))}
                          {notices.length > 2 && (
                            <span className="block text-muted-foreground">
                              and {notices.length - 2} more
                            </span>
                          )}
                        </>
                      ) : covered?.has(outage.plant) ? (
                        <span className="text-muted-foreground">none</span>
                      ) : null}
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {outages.length > LIMIT && (
        <p className="mt-2 text-xs text-muted-foreground">
          Showing the first {LIMIT} of {outages.length} outages. Narrow the
          filters, or click a plant, to see the rest.
        </p>
      )}
    </div>
  )
}
