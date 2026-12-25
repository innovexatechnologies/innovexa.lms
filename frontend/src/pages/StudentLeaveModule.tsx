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
import type { StudentLeaveRequest, StudentLeaveStatus, StudentLeaveType } from '../types/studentLeave'

type Notice = { kind: 'error' | 'success'; text: string } | null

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
}: {
  profile: UserProfile
  role: PortalRole
}) {
  const [requests, setRequests] = useState<StudentLeaveRequest[]>([])
  const [statusFilter, setStatusFilter] = useState<StudentLeaveStatus | 'all'>('pending')
  const [leaveType, setLeaveType] = useState<StudentLeaveType>('sick')
  const [startDate, setStartDate] = useState(localDateValue())
  const [endDate, setEndDate] = useState(localDateValue())
  const [reason, setReason] = useState('')
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [savingId, setSavingId] = useState('')
  const [notice, setNotice] = useState<Notice>(null)

  const reload = useCallback(async () => {
    return role === 'student'
      ? await loadStudentLeaveHistory(profile.id)
      : await loadReviewableStudentLeaves(statusFilter)
  }, [profile.id, role, statusFilter])

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setNotice(null)
      try {
        const nextRequests = await reload()
        if (active) setRequests(nextRequests)
      } catch (error) {
        if (active) setNotice({ kind: 'error', text: errorText(error) })
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => { active = false }
  }, [reload])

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
    setSavingId(request.id)
    setNotice(null)
    try {
      await reviewStudentLeave({
        leaveId: request.id,
        decision,
        reviewNote: reviewNotes[request.id] ?? '',
      })
      setNotice({
        kind: 'success',
        text: decision === 'approved'
          ? `Leave approved for ${request.studentName}. Matching attendance is now locked as leave.`
          : `Leave request rejected for ${request.studentName}.`,
      })
      setLoading(true)
      setRequests(await reload())
    } catch (error) {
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
        ) : requests.length === 0 ? (
          <div className="attendance-empty">
            {role === 'student' ? 'You have not submitted any leave requests.' : 'No leave requests match this filter.'}
          </div>
        ) : (
          <div className="student-leave-list">
            {requests.map((request) => (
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
                {role !== 'student' && request.status === 'pending' && (
                  <div className="student-leave-review-actions">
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
