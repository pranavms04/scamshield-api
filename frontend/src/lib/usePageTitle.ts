import { useEffect } from 'react'

/** Sets the browser tab title, e.g. "Report a scam · ScamShield". */
export function usePageTitle(title: string | null) {
  useEffect(() => {
    document.title = title ? `${title} · ScamShield` : 'ScamShield: check if a message is a scam'
  }, [title])
}
