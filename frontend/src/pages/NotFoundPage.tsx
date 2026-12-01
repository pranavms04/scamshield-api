import { Link } from 'react-router-dom'
import { Logo } from '../components/brand'
import { ButtonLink } from '../components/ui'
import { usePageTitle } from '../lib/usePageTitle'

export default function NotFoundPage() {
  usePageTitle('Page not found')
  return (
    <div className="flex min-h-dvh flex-col px-5 py-6 sm:px-8">
      <Link to="/" aria-label="ScamShield home" className="self-start"><Logo /></Link>
      <main className="mx-auto flex max-w-md flex-1 flex-col items-start justify-center">
        <p className="font-mono text-sm text-ink-3">404</p>
        <h1 className="mt-2 text-[28px] font-semibold text-ink">This page doesn’t exist</h1>
        <p className="mt-2 text-ink-2">The link may be broken, or the page may have moved. If someone sent you this link unexpectedly, be careful.</p>
        <ButtonLink to="/" className="mt-6">Go to ScamShield</ButtonLink>
      </main>
    </div>
  )
}
