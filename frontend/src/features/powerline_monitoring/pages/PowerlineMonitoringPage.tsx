import { useQuery } from "@tanstack/react-query"
import { useState } from "react"

import { RequestStatus } from "@/components/Common/RequestStatus"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { getOverview } from "@/features/powerline_monitoring/api"
import { FacilityChart } from "@/features/powerline_monitoring/components/FacilityChart"
import { HourTable } from "@/features/powerline_monitoring/components/HourTable"
import {
  DAY_OPTIONS,
  DEFAULT_DAYS,
  formatDayHour,
  LOW_FRACTION,
  SERIES_COLORS,
} from "@/features/powerline_monitoring/utils"
import { useEquinorFont } from "@/hooks/useEquinorFont"

const FIVE_MINUTES = 300_000

export function PowerlineMonitoringPage() {
  useEquinorFont()
  const [days, setDays] = useState<number>(DEFAULT_DAYS)

  const query = useQuery({
    queryKey: ["powerline_monitoring", "overview", days],
    queryFn: () => getOverview(days),
    staleTime: FIVE_MINUTES,
    refetchInterval: FIVE_MINUTES,
    placeholderData: (previous) => previous,
  })
  const data = query.data

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold">
            US Hourly Powerline Monitoring
          </h1>
          <p className="max-w-3xl text-sm text-muted-foreground">
            Hourly magnetic field readings from the Genscape powerline monitors
            at US LNG plants. They follow the electrical load on the plant's
            power line, so a sustained fall can point to reduced operations.
            Hours are UTC. In the tables, green is at or above the plant's
            average, grey is up to {Math.round(LOW_FRACTION * 100)}% below it
            and red is lower still.
            {data?.latest
              ? ` Latest reading: ${formatDayHour(Date.parse(data.latest))}.`
              : ""}
          </p>
          {query.isFetching && <RequestStatus>Updating...</RequestStatus>}
        </div>
        <Tabs value={String(days)} onValueChange={(v) => setDays(Number(v))}>
          <TabsList aria-label="Days shown">
            {DAY_OPTIONS.map((option) => (
              <TabsTrigger key={option} value={String(option)}>
                {option} days
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </header>

      {query.isError && (
        <Alert variant="destructive">
          <AlertTitle>Could not load the powerline monitoring</AlertTitle>
          <AlertDescription>
            Check the backend and Databricks connection, then reload the page.
          </AlertDescription>
        </Alert>
      )}

      {query.isPending && (
        <div className="flex flex-col gap-4">
          {Array.from({ length: 2 }, (_, i) => (
            <Skeleton key={i} className="h-96 w-full" />
          ))}
        </div>
      )}

      {data && data.facilities.length === 0 && (
        <p className="rounded-lg border p-6 text-sm text-muted-foreground">
          No readings yet.
        </p>
      )}

      {data?.facilities.map((series, index) => (
        <section
          key={series.facility}
          className="rounded-lg border p-4"
          aria-label={`Powerline magnetic field monitoring, ${series.facility}`}
        >
          <h2 className="mb-3 text-sm font-semibold">
            Powerline magnetic field monitoring ({series.facility})
          </h2>
          <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <FacilityChart
              series={series}
              color={SERIES_COLORS[index % SERIES_COLORS.length]}
            />
            <HourTable series={series} />
          </div>
        </section>
      ))}
    </div>
  )
}
