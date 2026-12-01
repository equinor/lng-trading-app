import type { FacilitySeries } from "@/features/powerline_monitoring/api"
import {
  formatDay,
  formatReading,
  isoToMs,
  TONE_CLASS,
  toneOf,
} from "@/features/powerline_monitoring/utils"

const CELL = "px-2 py-0.5 text-right tabular-nums"

function Reading({
  value,
  average,
  bold,
}: {
  value: number | null
  average: number
  bold?: boolean
}) {
  return (
    <td
      className={`${CELL} ${value === null ? "" : TONE_CLASS[toneOf(value, average)]} ${bold ? "font-semibold" : ""}`}
    >
      {formatReading(value)}
    </td>
  )
}

/** Readings by UTC hour (rows) and date (columns), coloured against the facility's average. */
export function HourTable({ series }: { series: FacilitySeries }) {
  const { average, dates, hours, date_averages } = series

  return (
    <div className="overflow-x-auto rounded-lg border">
      <table
        className="w-full border-collapse text-xs"
        aria-label={`${series.facility} readings by hour and date`}
      >
        <thead className="bg-muted text-muted-foreground">
          <tr className="border-b">
            <th scope="col" className="px-2 py-1.5 text-left font-medium">
              Hour
            </th>
            {dates.map((date) => (
              <th
                key={date}
                scope="col"
                className="px-2 py-1.5 text-right font-medium whitespace-nowrap"
              >
                {formatDay(isoToMs(date))}
              </th>
            ))}
            <th scope="col" className="px-2 py-1.5 text-right font-semibold">
              Total
            </th>
          </tr>
        </thead>
        <tbody>
          {hours.map((row) => (
            <tr
              key={row.hour}
              className="border-b last:border-0 hover:bg-muted/50"
            >
              <th
                scope="row"
                className="px-2 py-0.5 text-left font-normal text-muted-foreground tabular-nums"
              >
                {row.hour}
              </th>
              {row.values.map((value, index) => (
                <Reading key={dates[index]} value={value} average={average} />
              ))}
              <Reading value={row.average} average={average} bold />
            </tr>
          ))}
        </tbody>
        <tfoot className="bg-muted">
          <tr className="border-t font-semibold">
            <th scope="row" className="px-2 py-1.5 text-left">
              Total
            </th>
            {date_averages.map((value, index) => (
              <Reading
                key={dates[index]}
                value={value}
                average={average}
                bold
              />
            ))}
            <td className={`${CELL} py-1.5`}>{formatReading(average)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}
