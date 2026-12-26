import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  CalendarDays,
  CheckCircle2,
  FileText,
  Send,
  ShieldCheck,
  XCircle,
} from 'lucide-react'
import type { UserProfile, PortalRole } from '../lib/supabase'
import {
  loadReviewableStudentLeaves,
  loadStudentLeaveHistory,
  reviewStudentLeave,
  submitStudentLeaveRequest,
} from '../services/studentLeaveService'
import { leaveDaysInMonth, loadMonthlyLeaveQuotas as loadLeaveQuotas } from '../services/leaveQuotaService'
import type { MonthlyLeaveQuota } from '../services/leaveQuotaService'
import type { StudentLeaveRequest, StudentLeaveStatus, StudentLeaveType } from '../types/studentLeave'

type Notice = { kind: 'error' | 'success'; text: string } | null
export interface StudentLeaveQuotaContext {
  month: string
  monthlyDays: number
  usedDaysByPerson: Record<string, number>
}

const leaveTypes: Array<{ value: StudentLeaveType; label: string }> = [
  { value: 'sick', label: 'Sick leave' },
  { value: 'personal', label: 'Personal' },
  { value: 'emergency', label: 'Emergency' },
  { value: 'other', label: 'Other' },
]

function localDateValue(): string {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function formatDate(value: string): string {
  const date = new Date(`${value}T12:00:00`)
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date)
}

function formatTimestamp(value: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

function monthsInRange(startDate: string, endDate: string): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) return []
  const start = new Date(`${startDate.slice(0, 7)}-01T00:00:00Z`)
  const end = new Date(`${endDate.slice(0, 7)}-01T00:00:00Z`)
  const months: string[] = []
  for (const current = new Date(start); current <= end; current.setUTCMonth(current.getUTCMonth() + 1)) {
    months.push(current.toISOString().slice(0, 7))
  }
  return months
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'The leave request could not be processed.'
}

function LeaveStatusBadge({ status }: { status: StudentLeaveStatus }) {
  return (
    <span className={`attendance-status attendance-status-${status}`}>
      {status.charAt(0).toUpperCase() + status.slice(1)}
    </span>
  )
}

function Notice({ notice }: { notice: Notice }) {
  if (!notice) return null
  return (
    <div
      className={`attendance-message attendance-message-${notice.kind}`}
      role={notice.kind === 'error' ? 'alert' : 'status'}
    >
      {notice.text}
    </div>
  )
}

export function StudentLeaveModule({
  profile,
  role,
  quotaContext,
  onLeaveChanged,
}: {
  profile: UserProfile
  role: PortalRole
  quotaContext?: StudentLeaveQuotaContext
  onLeaveChanged?: () => void
}) {
  const [requests, setRequests] = useState<StudentLeaveRequest[]>([])
  const [statusFilter, setStatusFilter] = useState<StudentLeaveStatus | 'all'>('pending')
  const [search, setSearch] = useState('')
  const [leaveType, setLeaveType] = useState<StudentLeaveType>('sick')
  const [startDate, setStartDate] = useState(localDateValue())
  const [endDate, setEndDate] = useState(localDateValue())
  const [reason, setReason] = useState('')
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({})
  const [overrideReasons, setOverrideReasons] = useState<Record<string, string>>({})
  const [overrideEnabled, setOverrideEnabled] = useState<Record<string, boolean>>({})
  const [serverQuotaWarnings, setServerQuotaWarnings] = useState<Record<string, boolean>>({})
  const [studentQuota, setStudentQuota] = useState<MonthlyLeaveQuota | null>(null)
  const [quotaMonth, setQuotaMonth] = useState(localDateValue().slice(0, 7))
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [savingId, setSavingId] = useState('')
  const [notice, setNotice] = useState<Notice>(null)

  const reload = useCallback(async () => {
    return role === 'student'
      ? await loadStudentLeaveHistory(profile.id)
      : await loadReviewableStudentLeaves(statusFilter)
  }, [profile.id, role, statusFilter])

  const quotaDays = role === 'student' ? studentQuota?.monthlyDays : quotaContext?.monthlyDays
  const quotaUsage = (studentId: string, month: string) => {
    if (role !== 'student') return quotaContext?.usedDaysByPerson[studentId] ?? 0
    return requests
      .filter((request) => request.studentId === studentId && request.status === 'approved')
      .reduce((total, request) => total + leaveDaysInMonth(request.startDate, request.endDate, month), 0)
  }
  const ownRequestExceedsQuota = Boolean(studentQuota && monthsInRange(startDate, endDate).some((month) => {
    const requestedDays = leaveDaysInMonth(startDate, endDate, month)
    return requestedDays > 0
      && quotaUsage(profile.id, month) + requestedDays > studentQuota.monthlyDays
  }))

  function exceedsQuota(request: StudentLeaveRequest): boolean {
    if (role !== 'admin' || quotaDays === undefined) return false
    const month = quotaContext?.month
    if (!month) return false
    const newDays = leaveDaysInMonth(request.startDate, request.endDate, month)
    return newDays > 0 && quotaUsage(request.studentId, month) + newDays > quotaDays
  }
  const visibleRequests = requests.filter((request) =>
    role === 'student'
      || `${request.studentName} ${request.studentUniqueCode ?? ''}`
        .toLocaleLowerCase()
        .includes(search.trim().toLocaleLowerCase()),
  )

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setNotice(null)
      try {
        const nextRequests = await reload()
        if (active) setRequests(nextRequests)
        if (active && role === 'student') {
          const nextQuota = await loadLeaveQuotas()
          setStudentQuota(nextQuota.student)
        }
      } catch (error) {
        if (active) setNotice({ kind: 'error', text: errorText(error) })
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => { active = false }
  }, [reload, role])

  async function submitRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setNotice(null)
    try {
      await submitStudentLeaveRequest({
        studentId: profile.id,
        startDate,
        endDate,
        leaveType,
        reason,
      })
      setReason('')
      setNotice({ kind: 'success', text: 'Your leave request was submitted for review.' })
      setLoading(true)
      setRequests(await reload())
    } catch (error) {
      setNotice({ kind: 'error', text: errorText(error) })
    } finally {
      setLoading(false)
      setSaving(false)
    }
  }

  async function review(request: StudentLeaveRequest, decision: 'approved' | 'rejected') {
    const overQuota = decision === 'approved' && exceedsQuota(request)
    const needsOverride = overQuota || Boolean(serverQuotaWarnings[request.id])
    const overrideReason = overrideReasons[request.id]?.trim() ?? ''
    if (needsOverride && (!overrideEnabled[request.id] || overrideReason.length < 2)) {
      setNotice({ kind: 'error', text: 'This approval exceeds the monthly Student leave quota. Enable the Admin override and provide a reason.' })
      return
    }
    setSavingId(request.id)
    setNotice(null)
    try {
      await reviewStudentLeave({
        leaveId: request.id,
        decision,
        reviewNote: reviewNotes[request.id] ?? '',
        allowQuotaOverride: needsOverride && Boolean(overrideEnabled[request.id]),
        quotaOverrideReason: needsOverride ? overrideReason : '',
      })
      onLeaveChanged?.()
      setNotice({
        kind: 'success',
        text: decision === 'approved'
          ? `Leave approved for ${request.studentName}. Matching attendance is now locked as leave.`
          : `Leave request rejected for ${request.studentName}.`,
      })
      setLoading(true)
      setRequests(await reload())
    } catch (error) {
      if (role === 'admin' && decision === 'approved'
          && errorText(error).toLowerCase().includes('exceeds the monthly student leave quota')) {
        setServerQuotaWarnings((current) => ({ ...current, [request.id]: true }))
      }
      setNotice({ kind: 'error', text: errorText(error) })
    } finally {
      setLoading(false)
      setSavingId('')
    }
  }

  return (
    <div className="attendance-module student-leave-module">
      <div className="attendance-heading">
        <div>
          <span className="attendance-kicker"><CalendarDays size={15} /> Student leave</span>
          <h2>{role === 'student' ? 'Leave requests' : 'Student leave requests'}</h2>
          <p>{role === 'student'
            ? 'Submit a leave request and track its approval status.'
            : 'Review requests from students in your institute or assigned courses.'}</p>
        </div>
      </div>
      <Notice notice={notice} />

      {role === 'student' && (
        <section className="attendance-section">
          <div className="attendance-section-heading">
            <div>
              <h3>Submit a leave request</h3>
              <p>Approved leave protects attendance across your enrolled courses for the selected dates.</p>
            </div>
            <ShieldCheck size={20} aria-hidden="true" />
          </div>
          {studentQuota && (
            <div className="attendance-metrics student-leave-quota-metrics">
              <label className="teacher-attendance-month-filter">Quota month<input type="month" value={quotaMonth} onChange={(event) => setQuotaMonth(event.target.value)} /></label>
              <article className="attendance-metric attendance-metric-teal"><span className="attendance-metric-label">Monthly allowance</span><strong>{studentQuota.monthlyDays} days</strong></article>
              <article className="attendance-metric attendance-metric-blue"><span className="attendance-metric-label">Approved leave days</span><strong>{quotaUsage(profile.id, quotaMonth)}</strong></article>
              {quotaDays !== undefined && (
                <article className="attendance-metric attendance-metric-amber"><span className="attendance-metric-label">Remaining</span><strong>{Math.max(0, quotaDays - quotaUsage(profile.id, quotaMonth))}</strong></article>
              )}
            </div>
          )}
          <form className="attendance-filters student-leave-form" onSubmit={(event) => void submitRequest(event)}>
            <label>
              Leave type
              <select value={leaveType} onChange={(event) => setLeaveType(event.target.value as StudentLeaveType)}>
                {leaveTypes.map((type) => <option value={type.value} key={type.value}>{type.label}</option>)}
              </select>
            </label>
            <label>
              Start date
              <input type="date" value={startDate} max={endDate || undefined} required onChange={(event) => setStartDate(event.target.value)} />
            </label>
            <label>
              End date
              <input type="date" value={endDate} min={startDate || undefined} required onChange={(event) => setEndDate(event.target.value)} />
            </label>
            <label className="student-leave-reason">
              Reason
              <textarea value={reason} minLength={2} maxLength={2000} rows={3} required onChange={(event) => setReason(event.target.value)} />
            </label>
            {role === 'student' && studentQuota && ownRequestExceedsQuota && (
              <p className="attendance-message attendance-message-error" role="alert">
                This request exceeds your {studentQuota.monthlyDays}-day monthly allowance in at least one requested month. An Admin override is required for approval.
              </p>
            )}
            <div className="attendance-filter-actions">
              <button className="dashboard-primary-button" type="submit" disabled={saving || loading}>
                <Send size={15} /> {saving ? 'Submitting…' : 'Submit request'}
              </button>
            </div>
          </form>
        </section>
      )}

      {role !== 'student' && (
        <div className="attendance-filters student-leave-status-filter">
          <label>
            Request status
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as StudentLeaveStatus | 'all')}>
              <option value="pending">Pending review</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
              <option value="all">All requests</option>
            </select>
          </label>
          <label>
            Search Student
            <input value={search} placeholder="Name or INX-STU code" onChange={(event) => setSearch(event.target.value)} />
          </label>
        </div>
      )}

      <section className="attendance-section">
        <div className="attendance-section-heading">
          <div>
            <h3>{role === 'student' ? 'My leave history' : 'Leave request queue'}</h3>
            <p>{role === 'student' ? 'Review decisions and notes from the authorized reviewer.' : 'Teachers can review only students connected to their assigned courses.'}</p>
          </div>
        </div>
        {loading ? (
          <div className="attendance-loading" role="status">Loading leave requests…</div>
        ) : visibleRequests.length === 0 ? (
          <div className="attendance-empty">
            {role === 'student' ? 'You have not submitted any leave requests.' : 'No leave requests match these filters.'}
          </div>
        ) : (
          <div className="student-leave-list">
            {visibleRequests.map((request) => (
              <article className="student-leave-card" key={request.id}>
                <div className="student-leave-card-heading">
                  <div>
                    {role !== 'student' && (
                      <strong className="student-leave-student-name">
                        {request.studentName}
                        {request.studentUniqueCode && <span> · {request.studentUniqueCode}</span>}
                      </strong>
                    )}
                    <span className="student-leave-type">{request.leaveType.replace(/\b\w/g, (letter) => letter.toUpperCase())} leave</span>
                  </div>
                  <LeaveStatusBadge status={request.status} />
                </div>
                <p className="student-leave-dates">
                  {formatDate(request.startDate)}{request.endDate === request.startDate ? '' : ` – ${formatDate(request.endDate)}`}
                </p>
                <p className="student-leave-reason-text">{request.reason}</p>
                <div className="student-leave-meta">
                  <span><FileText size={14} /> Submitted {formatTimestamp(request.createdAt)}</span>
                  {request.reviewedAt && (
                    <span>
                      <ShieldCheck size={14} /> Reviewed by {request.reviewedByName ?? 'authorized reviewer'} · {formatTimestamp(request.reviewedAt)}
                    </span>
                  )}
                </div>
                {request.reviewNote && (
                  <div className="student-leave-review-note">
                    <strong>Review note</strong>
                    <p>{request.reviewNote}</p>
                  </div>
                )}
                {request.quotaOverrideReason && (
                  <div className="student-leave-review-note">
                    <strong>Admin quota override</strong>
                    <p>{request.quotaOverrideReason}</p>
                    <small>{request.quotaOverrideByName ?? 'Admin'} · {formatTimestamp(request.quotaOverrideAt)}</small>
                  </div>
                )}
                {role !== 'student' && request.status === 'pending' && (
                  <div className="student-leave-review-actions">
                    {role === 'admin' && (exceedsQuota(request) || serverQuotaWarnings[request.id]) ? (
                      <>
                        <p className="attendance-message attendance-message-error" role="alert">
                          This request exceeds the monthly Student leave allowance for {quotaContext?.month ?? 'at least one requested month'}.
                        </p>
                        <label className="teacher-leave-override-check">
                          <input type="checkbox" checked={Boolean(overrideEnabled[request.id])} onChange={(event) => setOverrideEnabled((current) => ({ ...current, [request.id]: event.target.checked }))} />
                          Allow Admin quota override
                        </label>
                        {overrideEnabled[request.id] && (
                          <label>
                            Required override reason
                            <textarea rows={2} minLength={2} maxLength={1000} value={overrideReasons[request.id] ?? ''} onChange={(event) => setOverrideReasons((current) => ({ ...current, [request.id]: event.target.value }))} />
                          </label>
                        )}
                      </>
                    ) : null}
                    <label>
                      Optional review note
                      <textarea
                        rows={2}
                        maxLength={1000}
                        value={reviewNotes[request.id] ?? ''}
                        onChange={(event) => setReviewNotes((current) => ({
                          ...current,
                          [request.id]: event.target.value,
                        }))}
                      />
                    </label>
                    <button
                      className="dashboard-primary-button"
                      type="button"
                      disabled={savingId === request.id}
                      onClick={() => void review(request, 'approved')}
                    >
                      <CheckCircle2 size={15} /> {savingId === request.id ? 'Saving…' : 'Approve'}
                    </button>
                    <button
                      className="small-action"
                      type="button"
                      disabled={savingId === request.id}
                      onClick={() => void review(request, 'rejected')}
                    >
                      <XCircle size={15} /> Reject
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
