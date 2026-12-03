import { useQuery } from "@tanstack/react-query"
import { useMemo, useState } from "react"

import { RequestStatus } from "@/components/Common/RequestStatus"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { getOverview, type OutageType } from "@/features/plant_outages/api"
import { CountryFilter } from "@/features/plant_outages/components/CountryFilter"
import { OutageTable } from "@/features/plant_outages/components/OutageTable"
import { OutageTimeline } from "@/features/plant_outages/components/OutageTimeline"
import { SourceSummary } from "@/features/plant_outages/components/SourceSummary"
import {
  DEFAULT_PRESET,
  formatDate,
  type PresetKey,
  presetOptions,
  presetRange,
  TYPE_BAR,
  toIso,
} from "@/features/plant_outages/utils"
import { useEquinorFont } from "@/hooks/useEquinorFont"
import { cn } from "@/lib/utils"

const FIVE_MINUTES = 5 * 60_000

type TypeChoice = "all" | OutageType

function Stat({
  label,
  value,
  note,
}: {
  label: string
  value: string
  note?: string
}) {
  return (
    <div className="rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-2xl font-semibold tabular-nums">{value}</p>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </div>
  )
}

export function PlantOutagesPage() {
  useEquinorFont()

  // Empty sets mean every country or source.
  const [countries, setCountries] = useState<Set<string>>(new Set())
  const [sources, setSources] = useState<Set<string>>(new Set())
  const [type, setType] = useState<TypeChoice>("all")
  const [preset, setPreset] = useState<PresetKey>(DEFAULT_PRESET)
  const [selected, setSelected] = useState<string | null>(null)

  const browserToday = useMemo(() => toIso(Date.now()), [])
  const range = presetRange(preset, browserToday)

  const countryList = useMemo(() => [...countries].sort(), [countries])
  const sourceList = useMemo(() => [...sources].sort(), [sources])

  const query = useQuery({
    queryKey: [
      "plant_outages",
      "overview",
      countryList,
      sourceList,
      type,
      range.start ?? null,
      range.end ?? null,
    ],
    queryFn: () =>
      getOverview({
        countries: countryList,
        sources: sourceList,
        types: type === "all" ? [] : [type],
        start: range.start,
        end: range.end,
      }),
    // Keep the old chart on screen while a filter change loads.
    placeholderData: (previous) => previous,
    staleTime: FIVE_MINUTES,
  })
  const data = query.data

  const toggleSource = (name: string) => {
    const next = new Set(sources)
    if (next.has(name)) next.delete(name)
    else next.add(name)
    setSources(next)
  }

  const plant =
    selected && data?.plants.some((p) => p.plant === selected) ? selected : null
  const tableEvents = useMemo(
    () =>
      (data?.events ?? []).filter((e) => plant === null || e.plant === plant),
    [data, plant],
  )

  const from = range.start ?? data?.facets.first_date ?? browserToday
  const to = range.end ?? data?.facets.last_date ?? browserToday

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">LNG Plant Outages</h1>
        <p className="max-w-4xl text-sm text-muted-foreground">
          Planned and unplanned outages from WoodMac, Kpler, Platts and Kayrros,
          one row per plant. The sources report the same outages on their own,
          so each has its own lane in a plant's row and their figures should not
          be added together. Bars that fade to the right have no end date yet.
        </p>
        {query.isFetching && <RequestStatus>Updating...</RequestStatus>}
      </header>

      {query.isError && (
        <Alert variant="destructive">
          <AlertTitle>Could not load the outages</AlertTitle>
          <AlertDescription>
            Check the backend and Databricks connection, then reload the page.
          </AlertDescription>
        </Alert>
      )}

      <section
        aria-label="Filters"
        className="flex flex-wrap items-center gap-3"
      >
        <CountryFilter
          countries={data?.facets.countries ?? []}
          selected={countries}
          onChange={setCountries}
        />
        <fieldset className="flex flex-wrap items-center gap-1.5">
          <legend className="sr-only">Source</legend>
          {(data?.facets.sources ?? []).map((source) => (
            <button
              key={source.name}
              type="button"
              aria-pressed={sources.has(source.name)}
              onClick={() => toggleSource(source.name)}
              className={cn(
                "rounded-md border px-2.5 py-1 text-xs transition-colors",
                sources.has(source.name)
                  ? "border-primary bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {source.name}
            </button>
          ))}
        </fieldset>
        <Tabs
          value={type}
          onValueChange={(value) => setType(value as TypeChoice)}
        >
          <TabsList aria-label="Outage type">
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="planned">Planned</TabsTrigger>
            <TabsTrigger value="unplanned">Unplanned</TabsTrigger>
          </TabsList>
        </Tabs>
        <Tabs value={preset} onValueChange={setPreset}>
          <TabsList aria-label="Period">
            {presetOptions(data?.today ?? browserToday).map((option) => (
              <TabsTrigger key={option.key} value={option.key}>
                {option.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </section>

      {query.isPending && <Skeleton className="h-96 w-full" />}

      {data && (
        <>
          <section aria-label="Summary" className="grid gap-3 sm:grid-cols-3">
            <Stat
              label="Plants out now"
              value={`${data.summary.plants_out_now} of ${data.summary.plants}`}
              note={`${data.summary.active_events} events under way on ${formatDate(data.today)}`}
            />
            <Stat
              label="Events in view"
              value={String(data.summary.events)}
              note={`${data.summary.planned} planned, ${data.summary.unplanned} unplanned`}
            />
            <Stat
              label="Plants with outages in view"
              value={String(data.summary.plants)}
              note={`${data.facets.countries.length} countries in the data`}
            />
          </section>

          {data.plants.length === 0 ? (
            <p className="rounded-lg border p-6 text-sm text-muted-foreground">
              No outages match these filters.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={cn("size-2.5 rounded-sm", TYPE_BAR.planned)}
                  />
                  Planned
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={cn("size-2.5 rounded-sm", TYPE_BAR.unplanned)}
                  />
                  Unplanned
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3 w-px bg-amber-500" />
                  Today
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-rose-500" />
                  Outage under way now
                </span>
                <span>
                  Lanes in a plant's row, top to bottom: WoodMac, Kpler, Platts,
                  Kayrros. Hover a bar for the event; click to list the plant's
                  events below.
                </span>
              </div>

              <OutageTimeline
                plants={data.plants}
                events={data.events}
                from={from}
                to={to}
                today={data.today}
                selected={plant}
                onSelect={setSelected}
              />
            </>
          )}

          <section aria-label="Sources" className="flex flex-col gap-2">
            <h2 className="text-sm font-semibold">By source</h2>
            <SourceSummary summary={data.summary} />
            <p className="text-xs text-muted-foreground">
              Lost volume is each event's total over its whole length, even
              where only part of it falls in the period shown.
            </p>
          </section>

          <section aria-label="Events" className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-sm font-semibold">
                {plant ? `Events at ${plant}` : "All events in view"} (
                {tableEvents.length})
              </h2>
              {plant && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setSelected(null)}
                >
                  Show all plants
                </Button>
              )}
            </div>
            <OutageTable events={tableEvents} />
          </section>
        </>
      )}
    </div>
  )
}
