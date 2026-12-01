import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, FileText, Plus } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { Alert, Button, ButtonLink, Card, EmptyState, PageHeader, Skeleton, StatusBadge } from '../components/ui'
import { EntityValue } from '../components/Verdict'
import { api, qs } from '../lib/api'
import { SCAM_TYPE_LABEL, formatDate, timeAgo } from '../lib/format'
import type { Report } from '../lib/types'
import { usePageTitle } from '../lib/usePageTitle'

const PAGE = 20

export default function MyReportsPage() {
  usePageTitle('My reports')
  const [params, setParams] = useSearchParams()
  const page = Math.max(0, Number(params.get('page')) || 0)
  const reports = useQuery({
    queryKey: ['my-reports', page],
    queryFn: () => api.get<Report[]>(`/v1/reports/mine${qs({ skip: page * PAGE, limit: PAGE })}`),
    placeholderData: (prev) => prev,
  })

  const data = reports.data ?? []
  return (
    <>
      <PageHeader
        title="My reports"
        description="Scams you told us about, and whether our team confirmed them."
        actions={<ButtonLink to="/app/report"><Plus className="size-4" aria-hidden /> New report</ButtonLink>}
      />
      {reports.isError && <Alert tone="danger" title="We couldn’t load your reports">{(reports.error as Error).message}</Alert>}
      <Card>
        {reports.isPending ? (
          <div className="divide-y divide-line">{Array.from({ length: 4 }, (_, i) => <div key={i} className="p-5"><Skeleton className="h-4 w-1/3" /><Skeleton className="mt-3 h-3 w-2/3" /></div>)}</div>
        ) : data.length === 0 && page === 0 ? (
          <EmptyState icon={<FileText className="size-5" />} title="No reports yet"
            action={<ButtonLink to="/app/report" variant="secondary">Report a scam</ButtonLink>}>
            When you report a scam, you’ll see it here with its status.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {data.map((r) => (
              <li key={r.id} className="grid gap-2 p-5 sm:grid-cols-[1fr_auto] sm:gap-6">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-mono text-xs text-ink-3">#{r.id}</span>
                    <span className="font-medium text-ink">{SCAM_TYPE_LABEL[r.scam_type]}</span>
                  </div>
                  <div className="mt-2"><EntityValue type={r.entity.type} value={r.entity.value} /></div>
                  <p className="mt-2 line-clamp-2 text-sm text-ink-2">{r.description}</p>
                  {r.status === 'rejected' && r.moderator_note && (
                    <p className="mt-2 rounded border-l-2 border-line-strong bg-paper px-3 py-1.5 text-sm text-ink-2">
                      <span className="font-medium text-ink">Why:</span> {r.moderator_note}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-3 sm:flex-col sm:items-end sm:gap-1.5">
                  <StatusBadge status={r.status} />
                  <time dateTime={r.created_at} title={formatDate(r.created_at)} className="text-xs text-ink-3">{timeAgo(r.created_at)}</time>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {(page > 0 || data.length === PAGE) && (
        <nav className="mt-4 flex items-center justify-between" aria-label="Pagination">
          <Button variant="secondary" size="sm" disabled={page === 0} icon={<ChevronLeft className="size-4" />}
            onClick={() => setParams({ page: String(page - 1) })}>Newer</Button>
          <span className="text-sm text-ink-3">Page {page + 1}</span>
          <Button variant="secondary" size="sm" disabled={data.length < PAGE} onClick={() => setParams({ page: String(page + 1) })}>
            Older <ChevronRight className="size-4" aria-hidden />
          </Button>
        </nav>
      )}
    </>
  )
}
