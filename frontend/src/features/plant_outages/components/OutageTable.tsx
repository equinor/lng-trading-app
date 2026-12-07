import { ArrowDown, ArrowUp } from "lucide-react"
import { useMemo, useState } from "react"

import type { OutageEvent } from "@/features/plant_outages/api"
import {
  formatDate,
  formatNumber,
  TYPE_LABEL,
  TYPE_TEXT,
} from "@/features/plant_outages/utils"

const LIMIT = 500

type Key =
  | "plant"
  | "country"
  | "source"
  | "outage_type"
  | "start"
  | "end"
  | "duration_days"
  | "offline_mmtpa"
  | "lost_mt"

const COLUMNS: { key: Key; label: string; numeric?: boolean }[] = [
  { key: "plant", label: "Plant" },
  { key: "country", label: "Country" },
  { key: "source", label: "Source" },
  { key: "outage_type", label: "Type" },
  { key: "start", label: "Start" },
  { key: "end", label: "End" },
  { key: "duration_days", label: "Days", numeric: true },
  { key: "offline_mmtpa", label: "Offline (mmtpa)", numeric: true },
  { key: "lost_mt", label: "Lost (Mt)", numeric: true },
]

function compare(a: OutageEvent, b: OutageEvent, key: Key) {
  const x = a[key]
  const y = b[key]
  // Missing values sort last whichever way the column is sorted.
  if (x === null && y === null) return 0
  if (x === null) return 1
  if (y === null) return -1
  if (typeof x === "number" && typeof y === "number") return x - y
  return String(x).localeCompare(String(y))
}

/** The events behind the timeline, newest first until a column is clicked. */
export function OutageTable({ events }: { events: OutageEvent[] }) {
  const [sort, setSort] = useState<{ key: Key; descending: boolean }>({
    key: "start",
    descending: true,
  })

  const sorted = useMemo(() => {
    const out = [...events].sort((a, b) => {
      const nullsLast =
        (a[sort.key] === null ? 1 : 0) - (b[sort.key] === null ? 1 : 0)
      if (nullsLast !== 0) return nullsLast
      const result = compare(a, b, sort.key)
      return sort.descending ? -result : result
    })
    return out.slice(0, LIMIT)
  }, [events, sort])

  const click = (key: Key) =>
    setSort((current) =>
      current.key === key
        ? { key, descending: !current.descending }
        : { key, descending: false },
    )

  return (
    <div>
      <div className="max-h-[480px] overflow-auto rounded-lg border">
        <table className="w-full text-xs" aria-label="Outage events">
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
            </tr>
          </thead>
          <tbody>
            {sorted.map((event) => (
              <tr
                key={event.id}
                className="border-b align-top last:border-0 hover:bg-muted/50"
              >
                <td className="px-3 py-1.5 whitespace-nowrap">
                  {event.plant}
                  {event.train ? (
                    <span className="block text-muted-foreground">
                      {event.train}
                    </span>
                  ) : null}
                </td>
                <td className="px-3 py-1.5 whitespace-nowrap">
                  {event.country}
                </td>
                <td className="px-3 py-1.5 whitespace-nowrap">
                  {event.source}
                </td>
                <td
                  className={`px-3 py-1.5 whitespace-nowrap ${TYPE_TEXT[event.outage_type]}`}
                >
                  {TYPE_LABEL[event.outage_type]}
                </td>
                <td className="px-3 py-1.5 whitespace-nowrap">
                  {formatDate(event.start)}
                </td>
                <td className="px-3 py-1.5 whitespace-nowrap">
                  {event.end ? formatDate(event.end) : "open"}
                  {event.open_ended && event.end ? " (open-ended)" : ""}
                </td>
                <td className="px-3 py-1.5 text-right tabular-nums">
                  {event.duration_days ?? ""}
                </td>
                <td className="px-3 py-1.5 text-right tabular-nums">
                  {formatNumber(event.offline_mmtpa)}
                </td>
                <td className="px-3 py-1.5 text-right tabular-nums">
                  {formatNumber(event.lost_mt, 3)}
                </td>
                <td
                  className="max-w-md px-3 py-1.5 text-muted-foreground"
                  title={event.comment ?? undefined}
                >
                  <span className="line-clamp-2">{event.comment}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {events.length > LIMIT && (
        <p className="mt-2 text-xs text-muted-foreground">
          Showing the first {LIMIT} of {events.length} events. Narrow the
          filters, or click a plant, to see the rest.
        </p>
      )}
    </div>
  )
}
