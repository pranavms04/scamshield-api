import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import { StrictMode, type ReactElement } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'
import { FeedbackProvider } from '../components/feedback'
import { ToastProvider } from '../components/toast'
import { AuthProvider } from '../lib/auth'
import { I18nProvider } from '../lib/i18n'

export function renderApp(ui: ReactElement, { route = '/' } = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  // StrictMode like the real app (main.tsx): it runs effects twice, which catches effects that undo themselves
  return render(
    <StrictMode>
    <I18nProvider>
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[route]}>
        <AuthProvider>
          <ToastProvider>
            <FeedbackProvider>{ui}</FeedbackProvider>
          </ToastProvider>
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>
    </I18nProvider>
    </StrictMode>,
  )
}

type Handler = (url: string, init: RequestInit) => { status: number; body?: unknown; headers?: Record<string, string> }

/** Replace fetch with a fake API. Returns the mock so tests can inspect calls. */
export function mockApi(handler: Handler) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init = {}) => {
    const { status, body, headers } = handler(String(input), init)
    return new Response(status === 204 ? null : JSON.stringify(body ?? {}), {
      status, headers: { 'Content-Type': 'application/json', ...headers },
    })
  })
}

export function jsonBody(init: RequestInit) {
  return JSON.parse(String(init.body))
}
