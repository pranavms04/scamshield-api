import { ShieldAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Logo, TrustStrip } from './brand'
import { SiteLinks } from './InfoLayout'

const STEPS = [
  { n: '1', title: 'Check', body: 'Paste a message, number, UPI ID or link. We tell you if it’s a scam.' },
  { n: '2', title: 'Report', body: 'Tell us about scams you get. Only our team sees your name.' },
  { n: '3', title: 'Protect others', body: 'Once confirmed, everyone who checks that number gets a warning.' },
]

export function AuthLayout({ title, subtitle, children, footer }: { title: string; subtitle: ReactNode; children: ReactNode; footer: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_minmax(0,500px)]">
      <div className="flex flex-col px-5 py-5 sm:px-10">
        <Link to="/" className="self-start" aria-label="ScamShield home"><Logo /></Link>
        <main className="mx-auto flex w-full max-w-[440px] flex-1 flex-col justify-center py-8 sm:py-12">
          <h1 className="text-[26px] font-semibold text-ink sm:text-[30px]">{title}</h1>
          <p className="mt-2 text-ink-2">{subtitle}</p>
          <div className="mt-7">{children}</div>
          <div className="mt-8 border-t border-line pt-6 text-[15px] text-ink-2">{footer}</div>
          <TrustStrip className="mt-6 text-[13px] lg:hidden" />
          <SiteLinks className="mt-4" />
        </main>
      </div>
      <aside className="relative hidden overflow-hidden bg-brand px-12 py-14 text-white lg:flex lg:flex-col lg:justify-between">
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.08]"
          style={{ backgroundImage: 'radial-gradient(#FFFFFF 1px, transparent 1px)', backgroundSize: '18px 18px' }}
          aria-hidden
        />
        <div className="relative">
          <p className="text-sm font-semibold text-white/75">How ScamShield helps you</p>
          <ol className="mt-8 space-y-7">
            {STEPS.map((s) => (
              <li key={s.n} className="flex gap-4">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white/15 text-sm font-semibold">{s.n}</span>
                <div>
                  <p className="text-lg font-semibold">{s.title}</p>
                  <p className="mt-1 text-white/80">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
        <figure className="relative rounded-xl bg-white p-5 text-ink shadow-pop">
          <p className="text-xs font-medium text-ink-3">SMS · from +91 98XXXXXX10</p>
          <p className="mt-1 text-[15px] leading-relaxed">
            “Your electricity will be cut tonight at 9:30 PM. Call our officer immediately.”
          </p>
          <figcaption className="mt-4 flex items-center gap-2 rounded-lg bg-danger-soft px-3 py-2 text-sm font-semibold text-danger">
            <ShieldAlert className="size-4" aria-hidden /> Scam alert: tries to rush you, fake electricity office
          </figcaption>
        </figure>
      </aside>
    </div>
  )
}
