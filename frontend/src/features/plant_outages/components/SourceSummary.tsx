import type { Summary } from "@/features/plant_outages/api"
import { formatNumber } from "@/features/plant_outages/utils"

/**
 * Outages per source in view. The sources report the same outages, so each source has its own
 * row and the rows are not added up; "only this source" counts the outages nobody else reports.
 */
export function SourceSummary({ summary }: { summary: Summary }) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-xs" aria-label="Outages in view by source">
        <thead className="bg-muted text-muted-foreground">
          <tr className="border-b">
            <th scope="col" className="px-3 py-1.5 text-left font-medium">
              Source
            </th>
            <th scope="col" className="px-3 py-1.5 text-right font-medium">
              Outages
            </th>
            <th scope="col" className="px-3 py-1.5 text-right font-medium">
              Only this source
            </th>
            <th scope="col" className="px-3 py-1.5 text-right font-medium">
              Plants
            </th>
            <th scope="col" className="px-3 py-1.5 text-right font-medium">
              Under way now
            </th>
            <th scope="col" className="px-3 py-1.5 text-right font-medium">
              Lost volume (Mt)
            </th>
          </tr>
        </thead>
        <tbody>
          {summary.by_source.map((row) => (
            <tr key={row.source} className="border-b last:border-0">
              <th scope="row" className="px-3 py-1.5 text-left font-medium">
                {row.source}
              </th>
              <td className="px-3 py-1.5 text-right tabular-nums">
                {row.outages}
              </td>
              <td className="px-3 py-1.5 text-right tabular-nums">
                {row.sole_outages}
              </td>
              <td className="px-3 py-1.5 text-right tabular-nums">
                {row.plants}
              </td>
              <td className="px-3 py-1.5 text-right tabular-nums">
                {row.active_outages}
              </td>
              <td className="px-3 py-1.5 text-right tabular-nums">
                {formatNumber(row.lost_mt, 1)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
