import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import seo from '../../public/seo.json'
import { useI18n } from './i18n'

const PAGES: Record<string, { title: string }> = seo.pages

/**
 * Sets the browser tab title, e.g. "Report a scam · ScamShield". Public pages use the same title the server sends to
 * search engines (public/seo.json), so the title doesn't change once the app starts; other languages keep the
 * translated title.
 */
export function usePageTitle(title: string | null) {
  const { pathname } = useLocation()
  const { lang } = useI18n()
  useEffect(() => {
    const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
    const known = lang === 'en' ? PAGES[path]?.title : undefined
    document.title = known ?? (title ? `${title} · ScamShield` : 'ScamShield: check if a message is a scam')
  }, [title, pathname, lang])
}
