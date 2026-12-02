import { ArrowLeft } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { HelplineNote, Logo } from './brand'
import { ButtonLink } from './ui'

export const LINKS = [
  { to: '/help', label: 'Help & safety' },
  { to: '/accuracy', label: 'How accurate is it?' },
  { to: '/privacy', label: 'Privacy' },
  { to: '/terms', label: 'Terms' },
]

/** The same small set of links in every footer, so Privacy/Terms/Help are always one tap away. */
export function SiteLinks({ className = '' }: { className?: string }) {
  return (
    <nav aria-label="About ScamShield" className={className}>
      <ul className="flex flex-wrap gap-x-4 gap-y-1">
        {LINKS.map((l) => (
          <li key={l.to}><Link to={l.to} className="inline-flex min-h-9 items-center text-sm text-ink-2 underline-offset-2 hover:text-ink hover:underline">{l.label}</Link></li>
        ))}
      </ul>
    </nav>
  )
}

export interface InfoSection { id: string; title: string; body: ReactNode }

/** Layout for reading pages (Help, Privacy, Terms): readable line length, a contents list on wide screens. */
export function InfoLayout({ eyebrow, title, intro, updated, sections, children }: {
  eyebrow: string; title: string; intro: ReactNode; updated?: string; sections: InfoSection[]; children?: ReactNode
}) {
  const { user } = useAuth()
  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex h-16 max-w-[1080px] items-center justify-between px-4 sm:px-8">
        <Link to="/" aria-label="ScamShield home"><Logo /></Link>
        <ButtonLink to={user ? '/app' : '/'} variant="secondary" size="sm">
          <ArrowLeft className="size-4" aria-hidden /> {user ? 'Back to app' : 'Home'}
        </ButtonLink>
      </header>

      <main className="mx-auto max-w-[1080px] px-5 pt-6 pb-16 sm:px-8">
        <p className="text-xs font-semibold tracking-[0.08em] text-ink-3 uppercase">{eyebrow}</p>
        <h1 className="mt-1.5 text-[28px] leading-tight font-semibold text-ink sm:text-[36px]">{title}</h1>
        <div className="mt-3 max-w-[68ch] text-[17px] text-ink-2">{intro}</div>
        {updated && <p className="mt-2 text-sm text-ink-3">Last updated {updated}</p>}
        {children}

        <div className="mt-10 grid gap-10 lg:grid-cols-[220px_minmax(0,1fr)]">
          <nav aria-label="On this page" className="hidden lg:block">
            <div className="sticky top-6">
              <p className="text-xs font-semibold tracking-[0.08em] text-ink-3 uppercase">On this page</p>
              <ol className="mt-3 flex flex-col gap-1 border-l border-line">
                {sections.map((s) => (
                  <li key={s.id}><a href={`#${s.id}`} className="-ml-px block border-l border-transparent py-1 pl-3 text-sm text-ink-2 hover:border-ink-3 hover:text-ink">{s.title}</a></li>
                ))}
              </ol>
            </div>
          </nav>
          <div className="flex max-w-[68ch] flex-col gap-9">
            {sections.map((s) => (
              <section key={s.id} id={s.id} className="scroll-mt-6">
                <h2 className="text-xl font-semibold text-ink">{s.title}</h2>
                <div className="prose-info mt-3 flex flex-col gap-3 text-[16px] leading-relaxed text-ink-2">{s.body}</div>
              </section>
            ))}
          </div>
        </div>

        <div className="mt-14 grid gap-6 border-t border-line pt-8 md:grid-cols-[1fr_380px] md:items-start">
          <SiteLinks />
          <HelplineNote />
        </div>
      </main>
    </div>
  )
}
