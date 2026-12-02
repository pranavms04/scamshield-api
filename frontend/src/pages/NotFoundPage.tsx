import { ArrowRight, Flag, LifeBuoy, MessageSquareText, Search } from 'lucide-react'
import { Link } from 'react-router-dom'
import { HelplineNote, Logo } from '../components/brand'
import { SiteLinks } from '../components/InfoLayout'
import { ButtonLink } from '../components/ui'
import { usePageTitle } from '../lib/usePageTitle'

// People usually land here from an old or mistyped link; offer the places they most likely wanted.
const PLACES = [
  { to: '/app', icon: <MessageSquareText className="size-5" aria-hidden />, title: 'Check a message', body: 'Paste an SMS or WhatsApp message.' },
  { to: '/app/lookup', icon: <Search className="size-5" aria-hidden />, title: 'Look up a number', body: 'See if a number, UPI ID or link was reported.' },
  { to: '/app/report', icon: <Flag className="size-5" aria-hidden />, title: 'Report a scam', body: 'Warn others about a scam you got.' },
  { to: '/help', icon: <LifeBuoy className="size-5" aria-hidden />, title: 'Help & safety', body: 'What to do if you lost money.' },
]

export default function NotFoundPage() {
  usePageTitle('Page not found')
  return (
    <div className="flex min-h-dvh flex-col px-5 py-6 sm:px-8">
      <Link to="/" aria-label="ScamShield home" className="self-start"><Logo /></Link>
      <main className="mx-auto grid w-full max-w-[1000px] flex-1 content-center gap-10 py-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,440px)] lg:items-center">
        <div>
          <p className="font-mono text-sm text-ink-3">404</p>
          <h1 className="mt-2 text-[28px] font-semibold text-ink sm:text-[36px]">This page doesn’t exist</h1>
          <p className="mt-3 max-w-[48ch] text-ink-2">The link may be broken, or the page may have moved. If someone sent you this link unexpectedly, be careful.</p>
          <ButtonLink to="/" className="mt-6">Go to ScamShield</ButtonLink>
          <div className="mt-8 max-w-md"><HelplineNote /></div>
        </div>
        <nav aria-label="Popular pages">
          <p className="text-sm font-semibold text-ink-2">You might be looking for</p>
          <ul className="mt-3 grid gap-2.5">
            {PLACES.map((p) => (
              <li key={p.to}>
                <Link to={p.to} className="group flex items-center gap-4 rounded-xl border border-line bg-surface p-4 shadow-card transition-colors duration-150 hover:border-brand/40">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand">{p.icon}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-ink">{p.title}</span>
                    <span className="block text-sm text-ink-2">{p.body}</span>
                  </span>
                  <ArrowRight className="size-4 shrink-0 text-ink-3 transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </main>
      <SiteLinks className="mx-auto w-full max-w-[1000px]" />
    </div>
  )
}
