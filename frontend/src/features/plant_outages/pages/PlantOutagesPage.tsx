import { useQuery } from "@tanstack/react-query"
import { useMemo, useState } from "react"

import { RequestStatus } from "@/components/Common/RequestStatus"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { getNotices } from "@/features/pipeline_notices/api"
import { getOverview, type OutageType } from "@/features/plant_outages/api"
import { CountryFilter } from "@/features/plant_outages/components/CountryFilter"
import { NoticeTable } from "@/features/plant_outages/components/NoticeTable"
import { OutageDetails } from "@/features/plant_outages/components/OutageDetails"
import { OutageTable } from "@/features/plant_outages/components/OutageTable"
import { OutageTimeline } from "@/features/plant_outages/components/OutageTimeline"
import { SourceSummary } from "@/features/plant_outages/components/SourceSummary"
import {
  buildMarkers,
  coveredOutagePlants,
  inWindow,
  matchNotices,
  type NoticeMarker,
  SCOPE_OPTIONS,
  type ScopeChoice,
} from "@/features/plant_outages/notices"
import {
  DEFAULT_PRESET,
  formatDate,
  type PresetKey,
  presetOptions,
  presetRange,
  TYPE_BAR,
  toIso,
  toMs,
} from "@/features/plant_outages/utils"
import { getRegistry } from "@/features/plants/api"
import { useEquinorFont } from "@/hooks/useEquinorFont"
import { cn } from "@/lib/utils"

const FIVE_MINUTES = 5 * 60_000
const DAY_MS = 86_400_000
const NO_MARKERS: NoticeMarker[] = []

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
  const [selectedPlant, setSelectedPlant] = useState<string | null>(null)
  // One outage, or the outages behind a plant-level bar, open in the details panel.
  const [selected, setSelected] = useState<string[] | null>(null)
  const [showNotices, setShowNotices] = useState(true)
  const [scope, setScope] = useState<ScopeChoice>("delivery")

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

  // The registry and the notices are small and change rarely, so they load once alongside.
  const registry = useQuery({
    queryKey: ["plants", "registry"],
    queryFn: getRegistry,
    staleTime: Number.POSITIVE_INFINITY,
  })
  const noticesQuery = useQuery({
    queryKey: ["pipeline_notices", "overview"],
    queryFn: getNotices,
    staleTime: FIVE_MINUTES,
    enabled: showNotices,
  })

  const toggleSource = (name: string) => {
    const next = new Set(sources)
    if (next.has(name)) next.delete(name)
    else next.add(name)
    setSources(next)
  }

  const plant =
    selectedPlant && data?.plants.some((p) => p.plant === selectedPlant)
      ? selectedPlant
      : null
  const selectedOutages = useMemo(() => {
    if (!selected || !data) return []
    const wanted = new Set(selected)
    return data.outages.filter((o) => wanted.has(o.id))
  }, [data, selected])
  const selectedIds = useMemo(
    () => new Set(selectedOutages.map((o) => o.id)),
    [selectedOutages],
  )
  const tableOutages = useMemo(
    () =>
      (data?.outages ?? []).filter((o) => plant === null || o.plant === plant),
    [data, plant],
  )

  const from = range.start ?? data?.facets.first_date ?? browserToday
  const to = range.end ?? data?.facets.last_date ?? browserToday

  // Plants whose outage names have a notice mapping, whatever is on screen.
  const covered = useMemo(
    () =>
      showNotices && registry.data
        ? coveredOutagePlants(registry.data.plants)
        : new Set<string>(),
    [registry.data, showNotices],
  )
  // Notices placed on the plants in view and limited to the period, then lined up with the
  // outages. Matching is done here, on the registry's names, so the backend features stay apart.
  const { markers, outageNotices } = useMemo(() => {
    if (!showNotices || !data || !registry.data || !noticesQuery.data) {
      return {
        markers: NO_MARKERS,
        outageNotices: new Map<string, NoticeMarker[]>(),
      }
    }
    const fromMs = toMs(from)
    const toMs_ = toMs(to) + DAY_MS
    const placed = buildMarkers(
      noticesQuery.data.notices,
      registry.data.plants,
      scope,
      data.plants.map((p) => p.plant),
    ).filter((marker) => inWindow(marker, fromMs, toMs_))
    return {
      markers: placed,
      outageNotices: matchNotices(data.outages, placed),
    }
  }, [showNotices, data, registry.data, noticesQuery.data, scope, from, to])

  const tableMarkers = useMemo(
    () => markers.filter((m) => plant === null || m.plant === plant),
    [markers, plant],
  )
  const plannedCovered = useMemo(
    () =>
      (data?.outages ?? []).filter(
        (o) => o.outage_type === "planned" && covered.has(o.plant),
      ),
    [data, covered],
  )
  const plannedWithNotice = plannedCovered.filter((o) =>
    outageNotices.has(o.id),
  ).length

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">LNG Plant Outages</h1>
        <p className="max-w-4xl text-sm text-muted-foreground">
          Planned and unplanned outages from WoodMac, Kpler, Platts and Kayrros.
          A plant's row aggregates every outage at the plant; expand it for a
          plant-level row and one row per train. A bar is a period with an
          outage under way; click it to see each outage in that period, with
          every source's account side by side. Bars that fade to the right have
          no end date yet; hollow bars are known to the month only. For US
          plants, pipeline notices that name the plant sit under the outages: a
          pin where the pipeline announced the dates, a dotted lead to the
          period they cover.
        </p>
        {(query.isFetching || noticesQuery.isFetching) && (
          <RequestStatus>Updating...</RequestStatus>
        )}
      </header>

      {query.isError && (
        <Alert variant="destructive">
          <AlertTitle>Could not load the outages</AlertTitle>
          <AlertDescription>
            Check the backend and Databricks connection, then reload the page.
          </AlertDescription>
        </Alert>
      )}
      {showNotices && (noticesQuery.isError || registry.isError) && (
        <Alert variant="destructive">
          <AlertTitle>Could not load the pipeline notices</AlertTitle>
          <AlertDescription>
            The outages still show. Reload the page to try the notices again.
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
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-pressed={showNotices}
            onClick={() => setShowNotices((on) => !on)}
            className={cn(
              "rounded-md border px-2.5 py-1 text-xs transition-colors",
              showNotices
                ? "border-violet-600 bg-violet-600 text-white"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            Pipeline notices
          </button>
          {showNotices && (
            <Tabs
              value={scope}
              onValueChange={(value) => setScope(value as ScopeChoice)}
            >
              <TabsList aria-label="Notice scope">
                {SCOPE_OPTIONS.map((option) => (
                  <TabsTrigger
                    key={option.key}
                    value={option.key}
                    title={option.title}
                  >
                    {option.label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          )}
        </div>
      </section>

      {query.isPending && <Skeleton className="h-96 w-full" />}

      {data && (
        <>
          <section
            aria-label="Summary"
            className={cn(
              "grid gap-3 sm:grid-cols-3",
              showNotices && "lg:grid-cols-4",
            )}
          >
            <Stat
              label="Plants out now"
              value={`${data.summary.plants_out_now} of ${data.summary.plants}`}
              note={`${data.summary.active_outages} outages under way on ${formatDate(data.today)}`}
            />
            <Stat
              label="Outages in view"
              value={String(data.summary.outages)}
              note={`${data.summary.planned} planned, ${data.summary.unplanned} unplanned · ${data.summary.multi_source} reported by more than one source`}
            />
            <Stat
              label="Plants with outages in view"
              value={String(data.summary.plants)}
              note={`${data.facets.countries.length} countries in the data`}
            />
            {showNotices && (
              <Stat
                label="Planned outages with a pipeline notice"
                value={
                  plannedCovered.length
                    ? `${plannedWithNotice} of ${plannedCovered.length}`
                    : "—"
                }
                note={`${markers.length} ${markers.length === 1 ? "notice" : "notices"} in view at plants with notice coverage`}
              />
            )}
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
                    className={cn("h-2.5 w-5 rounded-[2px]", TYPE_BAR.planned)}
                  />
                  Planned
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={cn(
                      "h-2.5 w-5 rounded-[2px]",
                      TYPE_BAR.unplanned,
                    )}
                  />
                  Unplanned
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={cn("h-2.5 w-5 rounded-[2px]", TYPE_BAR.mixed)}
                  />
                  Both, in one plant-level bar
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-5 rounded-[2px] border border-sky-500" />
                  Month known only
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3 w-px bg-amber-500" />
                  Today
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-rose-500" />
                  Outage under way now
                </span>
                {showNotices && (
                  <>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-[7px] rotate-45 rounded-[1px] bg-violet-600 dark:bg-violet-400" />
                      Notice announced
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-[7px] rotate-45 rounded-[1px] border border-violet-600 dark:border-violet-400" />
                      Latest revision
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-5 rounded-[2px] border border-violet-500 bg-violet-500/25" />
                      Period the notice covers
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className={cn(
                          "h-2.5 w-5 rounded-[2px] ring-1 ring-violet-500",
                          TYPE_BAR.planned,
                        )}
                      />
                      Outage with a matching notice
                    </span>
                  </>
                )}
                <span>
                  Click a bar for details, a plant name to list its outages
                  below, and the chevron to see each train.
                </span>
              </div>

              <div
                className={cn(
                  "grid gap-4",
                  selectedOutages.length > 0 &&
                    "xl:grid-cols-[minmax(0,1fr)_minmax(480px,45%)]",
                )}
              >
                <OutageTimeline
                  plants={data.plants}
                  outages={data.outages}
                  notices={markers}
                  outageNotices={outageNotices}
                  from={from}
                  to={to}
                  today={data.today}
                  selectedPlant={plant}
                  onSelectPlant={setSelectedPlant}
                  selected={selected ?? []}
                  onSelect={setSelected}
                />
                {selectedOutages.length > 0 && (
                  <OutageDetails
                    outages={selectedOutages}
                    notices={outageNotices}
                    onClose={() => setSelected(null)}
                  />
                )}
              </div>
            </>
          )}

          <section aria-label="Sources" className="flex flex-col gap-2">
            <h2 className="text-sm font-semibold">By source</h2>
            <SourceSummary summary={data.summary} />
            <p className="text-xs text-muted-foreground">
              Lost volume is each source's total over the whole length of its
              outages, even where only part of it falls in the period shown.
            </p>
          </section>

          <section aria-label="Outages" className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-sm font-semibold">
                {plant ? `Outages at ${plant}` : "All outages in view"} (
                {tableOutages.length})
              </h2>
              {plant && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setSelectedPlant(null)}
                >
                  Show all plants
                </Button>
              )}
            </div>
            <OutageTable
              outages={tableOutages}
              outageNotices={showNotices ? outageNotices : undefined}
              covered={covered}
              selected={selectedIds.size === 1 ? [...selectedIds][0] : null}
              onSelect={(id) => setSelected(id ? [id] : null)}
            />
          </section>

          {showNotices && (
            <section
              aria-label="Pipeline notices"
              className="flex flex-col gap-2"
            >
              <h2 className="text-sm font-semibold">
                {plant
                  ? `Pipeline notices for ${plant}`
                  : "Pipeline notices in view"}{" "}
                ({tableMarkers.length})
              </h2>
              <p className="text-xs text-muted-foreground">
                Latest version of each notice. "Announced" is the first posting
                that gave the current dates; "Lines up with" are the outages
                within a week of the notice period at the same plant, through
                the plant registry.
              </p>
              {tableMarkers.length === 0 ? (
                <p className="rounded-lg border p-6 text-sm text-muted-foreground">
                  {noticesQuery.isPending
                    ? "Loading notices..."
                    : "No pipeline notices in this period for the plants in view."}
                </p>
              ) : (
                <NoticeTable markers={tableMarkers} outages={data.outages} />
              )}
            </section>
          )}
        </>
      )}
    </div>
  )
}
