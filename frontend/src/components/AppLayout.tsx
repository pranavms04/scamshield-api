import clsx from 'clsx'
import { FileText, Flag, Gauge, LifeBuoy, LogIn, LogOut, MessageSquareHeart, Search, ShieldCheck, UserCog } from 'lucide-react'
import type { ReactNode } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useI18n } from '../lib/i18n'
import type { MessageKey } from '../lib/locales/en'
import { HelplineNote, Logo } from './brand'
import { useFeedback } from './feedback'
import { Preferences } from './Preferences'

interface NavItem { to: string; label: MessageKey; short: MessageKey; icon: ReactNode; end?: boolean }

const MAIN: NavItem[] = [
  { to: '/app', label: 'nav.check', short: 'nav.check_short', icon: <ShieldCheck className="size-5" aria-hidden />, end: true },
  { to: '/app/lookup', label: 'nav.lookup', short: 'nav.lookup_short', icon: <Search className="size-5" aria-hidden /> },
  { to: '/app/report', label: 'nav.report', short: 'nav.report_short', icon: <Flag className="size-5" aria-hidden /> },
  { to: '/app/reports', label: 'nav.reports', short: 'nav.reports', icon: <FileText className="size-5" aria-hidden /> },
]

// Guests can check and look up; reporting asks them to sign in (RequireAuth sends them back afterwards)
const GUEST_MAIN: NavItem[] = MAIN.filter((it) => it.to !== '/app/reports')
const SIGN_IN_TAB: NavItem = { to: '/login', label: 'nav.sign_in', short: 'nav.sign_in', icon: <LogIn className="size-5" aria-hidden /> }

const SETTINGS: NavItem = { to: '/app/settings', label: 'nav.account', short: 'nav.account', icon: <UserCog className="size-5" aria-hidden /> }

function initials(name: string | null, email: string) {
  const parts = (name?.trim() || email).split(/[\s@.]+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase()
}

function firstName(name: string | null) {
  return name?.trim().split(/\s+/)[0] ?? null
}

/** Desktop sidebar */
function Sidebar() {
  const { user, signOut } = useAuth()
  const { t } = useI18n()
  const feedback = useFeedback()
  const items = user ? [...MAIN, SETTINGS] : GUEST_MAIN
  return (
    <div className="flex h-full flex-col">
      <div className="px-5 pt-5 pb-4">
        <NavLink to="/app" aria-label="ScamShield home"><Logo /></NavLink>
        <div className="mt-4"><Preferences align="left" /></div>
      </div>
      <nav className="flex-1 px-3" aria-label="Main">
        <ul className="flex flex-col gap-0.5">
          {items.map((it) => (
            <li key={it.to}>
              <NavLink
                to={it.to}
                end={it.end}
                className={({ isActive }) => clsx(
                  'flex h-11 items-center gap-3 rounded-md px-3 text-[15px] transition-colors duration-150',
                  isActive ? 'bg-surface font-medium text-ink shadow-card' : 'text-ink-2 hover:bg-sunken hover:text-ink',
                )}
              >
                {it.icon}
                {t(it.label)}
              </NavLink>
            </li>
          ))}
          <li>
            <button onClick={feedback.open}
              className="flex h-11 w-full items-center gap-3 rounded-md px-3 text-[15px] text-ink-2 transition-colors duration-150 hover:bg-sunken hover:text-ink cursor-pointer">
              <MessageSquareHeart className="size-5" aria-hidden /> {t('nav.feedback')}
            </button>
          </li>
          <li>
            <NavLink to="/help"
              className="flex h-11 items-center gap-3 rounded-md px-3 text-[15px] text-ink-2 transition-colors duration-150 hover:bg-sunken hover:text-ink">
              <LifeBuoy className="size-5" aria-hidden /> {t('nav.help')}
            </NavLink>
          </li>
          <li>
            <NavLink to="/accuracy"
              className="flex h-11 items-center gap-3 rounded-md px-3 text-[15px] text-ink-2 transition-colors duration-150 hover:bg-sunken hover:text-ink">
              <Gauge className="size-5" aria-hidden /> {t('nav.accuracy')}
            </NavLink>
          </li>
        </ul>
      </nav>
      <div className="flex flex-col gap-3 p-3">
        <HelplineNote compact />
        {!user && (
          <div className="flex flex-col gap-2 rounded-md border border-line bg-surface p-3">
            <p className="text-xs text-ink-2">{t('nav.guest_hint')}</p>
            <NavLink to="/login" className="flex h-10 items-center justify-center rounded-md bg-brand text-sm font-medium text-white hover:bg-brand-hover">{t('nav.sign_in')}</NavLink>
            <NavLink to="/register" className="flex h-10 items-center justify-center rounded-md border border-line-strong text-sm font-medium text-ink hover:bg-sunken">{t('nav.create_account')}</NavLink>
          </div>
        )}
        {user && <div className="flex items-center gap-3 rounded-md px-2 py-2">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand text-xs font-semibold text-white" aria-hidden>
            {initials(user.full_name, user.email)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-ink">{user.full_name ?? user.email}</p>
            <p className="truncate text-xs text-ink-3">{user.email}</p>
          </div>
          <button
            onClick={signOut}
            className="flex size-9 items-center justify-center rounded-md text-ink-2 hover:bg-sunken hover:text-ink cursor-pointer"
            aria-label={t('nav.sign_out')}
            title={t('nav.sign_out')}
          >
            <LogOut className="size-4" />
          </button>
        </div>}
      </div>
    </div>
  )
}

export function AppLayout() {
  const { user } = useAuth()
  const { t } = useI18n()
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[256px_1fr]">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-surface focus:px-3 focus:py-2 focus:shadow-pop">
        Skip to content
      </a>

      <aside className="sticky top-0 hidden h-dvh border-r border-line bg-paper lg:block">
        <Sidebar />
      </aside>

      {/* Mobile: slim top bar with greeting + settings, bottom tab bar for the main actions */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line bg-paper/95 px-4 backdrop-blur lg:hidden">
        <NavLink to="/app" aria-label="ScamShield home"><Logo /></NavLink>
        <div className="flex items-center gap-2">
        <Preferences compact />
        {!user && (
          <NavLink to="/login" className="flex h-10 items-center whitespace-nowrap rounded-full border border-line-strong px-4 text-sm font-medium text-ink hover:bg-sunken">
            {t('nav.sign_in')}
          </NavLink>
        )}
        {user && <NavLink
          to="/app/settings"
          className="flex h-10 items-center gap-2 rounded-full pr-1 pl-3 text-sm text-ink-2 hover:bg-sunken"
          aria-label="Account and settings"
        >
          {firstName(user?.full_name ?? null) && <span className="hidden max-w-[9rem] truncate sm:inline">Hi, {firstName(user?.full_name ?? null)}</span>}
          <span className="flex size-8 items-center justify-center rounded-full bg-brand text-[11px] font-semibold text-white" aria-hidden>
            {initials(user.full_name, user.email)}
          </span>
        </NavLink>}
        </div>
      </header>

      <main id="main" className="min-w-0 px-4 pt-6 pb-28 sm:px-8 lg:px-12 lg:py-10">
        <div className="mx-auto max-w-[1080px] 2xl:max-w-[1240px]">
          <Outlet />
        </div>
      </main>

      <nav
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 backdrop-blur lg:hidden"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
        aria-label="Main"
      >
        <ul className="grid grid-cols-4">
          {(user ? MAIN : [...GUEST_MAIN, SIGN_IN_TAB]).map((it) => (
            <li key={it.to}>
              <NavLink
                to={it.to}
                end={it.end}
                className={({ isActive }) => clsx(
                  'flex min-h-16 flex-col items-center justify-center gap-1 px-1 py-1.5 text-center text-[11px] leading-tight font-medium transition-colors duration-150',
                  isActive ? 'text-brand' : 'text-ink-3 hover:text-ink',
                )}
              >
                {({ isActive }) => (
                  <>
                    <span className={clsx('flex h-7 w-12 items-center justify-center rounded-full', isActive && 'bg-brand-soft')}>{it.icon}</span>
                    {t(it.short)}
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )
}
