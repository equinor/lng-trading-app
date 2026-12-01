import { useMemo } from "react"
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"

import type { FacilitySeries } from "@/features/powerline_monitoring/api"
import {
  formatDay,
  formatDayHour,
  midnightTicks,
  paddedDomain,
  TOOLTIP_STYLE,
} from "@/features/powerline_monitoring/utils"

type Props = {
  series: FacilitySeries
  color: string
}

const HEIGHT = 560

/** Hourly magnetic field as an area chart, with the average over the window as a dashed line. */
export function FacilityChart({ series, color }: Props) {
  const data = useMemo(
    () => series.points.map((p) => ({ x: Date.parse(p.ts), value: p.value })),
    [series],
  )
  const [lo, hi] = useMemo(() => paddedDomain(data.map((d) => d.value)), [data])
  const ticks = useMemo(
    () =>
      data.length ? midnightTicks(data[0].x, data[data.length - 1].x) : [],
    [data],
  )
  const gradientId = `fill-${series.facility.replace(/\W/g, "")}`

  return (
    <div className="select-none text-muted-foreground">
      <ResponsiveContainer width="100%" height={HEIGHT}>
        <AreaChart
          data={data}
          margin={{ top: 12, right: 16, bottom: 0, left: 0 }}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.55} />
              <stop offset="100%" stopColor={color} stopOpacity={0.25} />
            </linearGradient>
          </defs>
          <CartesianGrid
            stroke="currentColor"
            strokeOpacity={0.15}
            vertical={false}
          />
          <XAxis
            dataKey="x"
            type="number"
            scale="time"
            domain={["dataMin", "dataMax"]}
            ticks={ticks}
            tickFormatter={formatDay}
            tick={{ fill: "currentColor", fontSize: 11 }}
          />
          <YAxis
            domain={[lo, hi]}
            tickCount={7}
            tickFormatter={(v: number) => v.toFixed(1)}
            tick={{ fill: "currentColor", fontSize: 11 }}
            width={44}
          />
          <Tooltip
            labelFormatter={(x) => formatDayHour(Number(x))}
            formatter={(value) => [Number(value).toFixed(2), "Magnetic field"]}
            contentStyle={TOOLTIP_STYLE}
          />
          <ReferenceLine
            y={series.average}
            stroke="currentColor"
            strokeDasharray="4 4"
            label={{
              value: `Average: ${series.average.toFixed(2)}`,
              position: "insideTopRight",
              fill: "currentColor",
              fontSize: 11,
            }}
          />
          <Area
            dataKey="value"
            type="monotone"
            stroke={color}
            strokeWidth={2}
            fill={`url(#${gradientId})`}
            baseValue={lo}
            dot={false}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}
