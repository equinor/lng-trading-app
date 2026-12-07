import { ChevronDown } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import type { CountryFacet } from "@/features/plant_outages/api"

type Props = {
  countries: CountryFacet[]
  /** Chosen countries. Nothing chosen means all of them. */
  selected: Set<string>
  onChange: (next: Set<string>) => void
}

function summary(selected: Set<string>) {
  if (selected.size === 0) return "All countries"
  if (selected.size <= 2) return [...selected].join(", ")
  return `${selected.size} countries`
}

export function CountryFilter({ countries, selected, onChange }: Props) {
  const toggle = (name: string) => {
    const next = new Set(selected)
    if (next.has(name)) next.delete(name)
    else next.add(name)
    onChange(next)
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className="justify-between gap-2">
          <span>Country: {summary(selected)}</span>
          <ChevronDown aria-hidden="true" className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="max-h-96 w-72 overflow-auto"
      >
        <DropdownMenuLabel>Country</DropdownMenuLabel>
        <DropdownMenuItem
          onSelect={(event) => {
            event.preventDefault()
            onChange(new Set())
          }}
        >
          All countries
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {countries.map((country) => (
          <DropdownMenuCheckboxItem
            key={country.name}
            checked={selected.has(country.name)}
            onCheckedChange={() => toggle(country.name)}
            // Keep the menu open so several countries can be ticked in one go.
            onSelect={(event) => event.preventDefault()}
          >
            <span className="flex-1">{country.name}</span>
            <span className="ml-3 text-xs text-muted-foreground">
              {country.plants} {country.plants === 1 ? "plant" : "plants"}
            </span>
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
