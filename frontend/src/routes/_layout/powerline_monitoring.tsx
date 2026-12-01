import { createFileRoute } from "@tanstack/react-router"

import { PowerlineMonitoringPage } from "@/features/powerline_monitoring/pages/PowerlineMonitoringPage"

export const Route = createFileRoute("/_layout/powerline_monitoring")({
  component: PowerlineMonitoringPage,
  head: () => ({
    meta: [{ title: "Powerline Monitoring - LNG Trading App" }],
  }),
})
