import { apiRequest } from "@/services/api_client"

const BASE = "/api/v1/plants"

/** A plant with the name each data source uses for it. */
export type Plant = {
  id: string
  name: string
  country: string
  // plant_name in the outage events
  outage_names: string[]
  // plant in the pipeline notice events
  notice_plants: string[]
  // plant in the feedgas (nominations) table
  nomination_plants: string[]
  powerline_facilities: string[]
  flare_camera_ids: string[]
}

export type RegistryResponse = { plants: Plant[] }

export function getRegistry() {
  return apiRequest<RegistryResponse>(`${BASE}/registry`)
}
