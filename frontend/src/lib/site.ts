import { useQuery } from '@tanstack/react-query'
import { api } from './api'

export interface SiteInfo {
  contact_email: string | null
  grievance_officer: string | null
  password_reset_by_email: boolean
  reset_link_minutes: number
}

/** Public settings from the server (contact address, whether reset emails can be sent). Fetched once per visit. */
export function useSiteInfo() {
  return useQuery({ queryKey: ['site'], queryFn: () => api.get<SiteInfo>('/v1/site'), staleTime: Infinity, gcTime: Infinity })
}
