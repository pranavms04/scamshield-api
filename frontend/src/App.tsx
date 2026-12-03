import type { ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { AppLayout } from './components/AppLayout'
import { SlowNotice } from './components/SlowNotice'
import { Spinner } from './components/ui'
import { useAuth } from './lib/auth'
import AccuracyPage from './pages/AccuracyPage'
import ForgotPasswordPage from './pages/ForgotPasswordPage'
import HelpPage from './pages/HelpPage'
import PrivacyPage from './pages/PrivacyPage'
import ResetPasswordPage from './pages/ResetPasswordPage'
import TermsPage from './pages/TermsPage'
import CheckPage from './pages/CheckPage'
import LandingPage from './pages/LandingPage'
import LoginPage from './pages/LoginPage'
import LookupPage from './pages/LookupPage'
import MyReportsPage from './pages/MyReportsPage'
import NotFoundPage from './pages/NotFoundPage'
import RegisterPage from './pages/RegisterPage'
import ReportPage from './pages/ReportPage'
import SettingsPage from './pages/SettingsPage'

function FullPageLoader() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-5">
      <Spinner label="Loading your account" />
      <SlowNotice pending className="max-w-sm" />
    </div>
  )
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) return <FullPageLoader />
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  return <>{children}</>
}

/** Wait while a remembered session is being restored, so a signed-in visitor doesn't flash the guest layout */
function RestoreSession({ children }: { children: ReactNode }) {
  const { loading } = useAuth()
  return loading ? <FullPageLoader /> : <>{children}</>
}

function GuestOnly({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) return <FullPageLoader />
  return user ? <Navigate to="/app" replace /> : <>{children}</>
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/accuracy" element={<AccuracyPage />} />
      <Route path="/help" element={<HelpPage />} />
      <Route path="/privacy" element={<PrivacyPage />} />
      <Route path="/terms" element={<TermsPage />} />
      <Route path="/forgot-password" element={<GuestOnly><ForgotPasswordPage /></GuestOnly>} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/login" element={<GuestOnly><LoginPage /></GuestOnly>} />
      <Route path="/register" element={<GuestOnly><RegisterPage /></GuestOnly>} />
      {/* Checking and looking up work without an account; reporting and the account pages need sign-in */}
      <Route path="/app" element={<RestoreSession><AppLayout /></RestoreSession>}>
        <Route index element={<CheckPage />} />
        <Route path="lookup" element={<LookupPage />} />
        <Route path="report" element={<RequireAuth><ReportPage /></RequireAuth>} />
        <Route path="reports" element={<RequireAuth><MyReportsPage /></RequireAuth>} />
        <Route path="settings" element={<RequireAuth><SettingsPage /></RequireAuth>} />
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  )
}
