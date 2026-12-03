import { createFileRoute } from "@tanstack/react-router"

import { PlantOutagesPage } from "@/features/plant_outages/pages/PlantOutagesPage"

export const Route = createFileRoute("/_layout/plant_outages")({
  component: PlantOutagesPage,
  head: () => ({
    meta: [{ title: "Plant Outages - LNG Trading App" }],
  }),
})
