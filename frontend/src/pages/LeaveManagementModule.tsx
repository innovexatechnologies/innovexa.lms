import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  CalendarDays,
  CheckCircle2,
  Save,
  ShieldCheck,
  XCircle,
} from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import type { UserProfile } from '../lib/supabase'
import {
  loadAdminTeacherLeaveRequests,
  loadMonthlyLeaveBalances,
  loadMonthlyLeaveQuotas,
  loadTeacherLeaveRequests,
  reviewTeacherLeaveRequest,
  saveMonthlyLeaveQuota,
  submitTeacherLeaveRequest,
  type AdminTeacherLeaveRequest,
  type LeaveQuotaRole,
  type MonthlyLeaveBalance,
  type MonthlyLeaveQuota,
} from '../services/leaveQuotaService'
import type { TeacherLeave, TeacherLeaveStatus } from '../types/teacherAttendance'
import { StudentLeaveModule } from './StudentLeaveModule'

type Notice = { kind: 'error' | 'success'; text: string } | null
type LeaveTab = 'student' | 'teacher'
const currentMonth = () => new Date().toISOString().slice(0, 7)
const localDate = () => {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'Leave information could not be loaded.'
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

function StatusBadge({ status }: { status: TeacherLeaveStatus }) {
  return <span className={`attendance-status attendance-status-${status}`}>{status}</span>
}

function Notice({ notice }: { notice: Notice }) {
  if (!notice) return null
  return (
    <div className={`attendance-message attendance-message-${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>
      {notice.text}
    </div>
  )
}

function QuotaSummary({
  role,
  quota,
  balances,
  month,
  onMonthChange,
}: {
  role: LeaveQuotaRole
  quota: MonthlyLeaveQuota
  balances: MonthlyLeaveBalance[]
  month: string
  onMonthChange: (month: string) => void
}) {
  return (
    <section className="attendance-section">
      <div className="attendance-section-heading">
        <div>
          <h3>{role === 'student' ? 'Student' : 'Teacher'} monthly leave quota</h3>
          <p>Approved calendar leave days are counted against the selected month.</p>
        </div>
        <label>
          Month
          <input type="month" value={month} onChange={(event) => onMonthChange(event.target.value)} />
        </label>
      </div>
      {balances.length === 0 ? (
        <div className="attendance-empty">No approved {role} accounts are available.</div>
      ) : (
        <div className="attendance-table-wrap">
          <table className="attendance-table">
            <thead><tr><th>Name</th><th>Unique code</th><th>Monthly quota</th><th>Used</th><th>Remaining</th></tr></thead>
            <tbody>{balances.map((balance) => (
              <tr key={balance.id}>
                <td>{balance.fullName}</td>
                <td>{balance.uniqueCode ?? '—'}</td>
                <td>{quota.monthlyDays} days</td>
                <td>{balance.usedDays}</td>
                <td>
                  <span className={`attendance-status ${balance.overQuota ? 'attendance-status-absent' : 'attendance-status-present'}`}>
                    {balance.overQuota ? `${balance.usedDays - quota.monthlyDays} over quota` : balance.remainingDays}
                  </span>
                </td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function AdminTeacherLeaveQueue({
  month,
  quota,
  balances,
  onLeaveChanged,
}: {
  month: string
  quota: number
  balances: MonthlyLeaveBalance[]
  onLeaveChanged: () => void
}) {
  const [requests, setRequests] = useState<AdminTeacherLeaveRequest[]>([])
  const [status, setStatus] = useState<TeacherLeaveStatus | 'all'>('pending')
  const [search, setSearch] = useState('')
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [overrideReasons, setOverrideReasons] = useState<Record<string, string>>({})
  const [overrideEnabled, setOverrideEnabled] = useState<Record<string, boolean>>({})
  const [serverQuotaWarnings, setServerQuotaWarnings] = useState<Record<string, boolean>>({})
  const [loading, setLoading] = useState(true)
  const [savingId, setSavingId] = useState('')
  const [notice, setNotice] = useState<Notice>(null)
  const balanceByTeacher = useMemo(() => new Map(balances.map((item) => [item.id, item])), [balances])
  const visibleRequests = requests.filter((request) =>
    `${request.teacherName} ${request.uniqueCode ?? ''}`
      .toLocaleLowerCase()
      .includes(search.trim().toLocaleLowerCase()),
  )

  const reload = useCallback(async () => {
    try {
      setRequests(await loadAdminTeacherLeaveRequests(status))
    } catch (error) {
      setNotice({ kind: 'error', text: message(error) })
    } finally {
      setLoading(false)
    }
  }, [status])

  useEffect(() => {
    let active = true
    loadAdminTeacherLeaveRequests(status)
      .then((nextRequests) => {
        if (active) setRequests(nextRequests)
      })
      .catch((error: unknown) => {
        if (active) setNotice({ kind: 'error', text: message(error) })
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [status])

  function exceedsQuota(request: TeacherLeave): boolean {
    if (!request.teacherId || request.status !== 'pending') return false
    const balance = balanceByTeacher.get(request.teacherId)
    if (!balance || !request.leaveDate.startsWith(month)) return false
    return balance.usedDays + 1 > quota
  }

  async function review(request: AdminTeacherLeaveRequest, decision: 'approved' | 'rejected') {
    const overQuota = decision === 'approved' && exceedsQuota(request.leave)
    const needsOverride = overQuota || Boolean(serverQuotaWarnings[request.leave.id])
    const overrideReason = overrideReasons[request.leave.id]?.trim() ?? ''
    if (needsOverride && (!overrideEnabled[request.leave.id] || overrideReason.length < 2)) {
      setNotice({ kind: 'error', text: 'This approval exceeds the monthly quota. Enable the Admin override and provide a reason.' })
      return
    }
    setSavingId(request.leave.id)
    setNotice(null)
    try {
      await reviewTeacherLeaveRequest({
        leaveId: request.leave.id,
        decision,
        reviewNote: notes[request.leave.id] ?? '',
        allowQuotaOverride: needsOverride && Boolean(overrideEnabled[request.leave.id]),
        quotaOverrideReason: needsOverride ? overrideReason : '',
      })
      setNotice({
        kind: 'success',
        text: decision === 'approved'
          ? `Leave approved for ${request.teacherName}. Attendance has been synchronized.`
          : `Leave request rejected for ${request.teacherName}.`,
      })
      setLoading(true)
      await reload()
      onLeaveChanged()
    } catch (error) {
      if (decision === 'approved'
          && message(error).toLowerCase().includes('exceeds the monthly teacher leave quota')) {
        setServerQuotaWarnings((current) => ({ ...current, [request.leave.id]: true }))
      }
      setNotice({ kind: 'error', text: message(error) })
    } finally {
      setSavingId('')
    }
  }

  return (
    <section className="attendance-section">
      <div className="attendance-section-heading">
        <div><h3>Teacher leave requests</h3><p>Approvals synchronize attendance and over-quota approvals require an audited Admin reason.</p></div>
      </div>
      <Notice notice={notice} />
      <div className="attendance-filters">
        <label>
          Request status
          <select value={status} onChange={(event) => {
            setLoading(true)
            setNotice(null)
            setStatus(event.target.value as TeacherLeaveStatus | 'all')
          }}>
            <option value="pending">Pending review</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="all">All requests</option>
          </select>
        </label>
        <label>
          Search Teacher
          <input value={search} placeholder="Name or INX-TCH code" onChange={(event) => setSearch(event.target.value)} />
        </label>
      </div>
      {loading ? (
        <div className="attendance-loading" role="status">Loading Teacher leave requests…</div>
      ) : visibleRequests.length === 0 ? (
        <div className="attendance-empty">No Teacher leave requests match these filters.</div>
      ) : (
        <div className="student-leave-list">
          {visibleRequests.map((request) => {
            const overQuota = exceedsQuota(request.leave)
            const needsOverride = overQuota || serverQuotaWarnings[request.leave.id]
            return (
              <article className="student-leave-card" key={request.leave.id}>
                <div className="student-leave-card-heading">
                  <div>
                    <strong className="student-leave-student-name">{request.teacherName}{request.uniqueCode && ` · ${request.uniqueCode}`}</strong>
                    <p className="student-leave-dates">{formatDate(request.leave.leaveDate)}</p>
                  </div>
                  <StatusBadge status={request.leave.status} />
                </div>
                <p className="student-leave-reason-text">{request.leave.reason}</p>
                {needsOverride && (
                  <p className="attendance-message attendance-message-error" role="alert">
                    This request exceeds the monthly quota. The database has confirmed that an Admin override is required.
                  </p>
                )}
                {request.leave.quotaOverrideReason && (
                  <div className="student-leave-review-note">
                    <strong>Admin quota override</strong>
                    <p>{request.leave.quotaOverrideReason}</p>
                    <small>{formatTimestamp(request.leave.quotaOverrideAt)}</small>
                  </div>
                )}
                {request.leave.reviewNote && (
                  <div className="student-leave-review-note"><strong>Review note</strong><p>{request.leave.reviewNote}</p></div>
                )}
                {request.leave.status === 'pending' && (
                  <div className="student-leave-review-actions">
                    <label>
                      Optional review note
                      <textarea rows={2} maxLength={1000} value={notes[request.leave.id] ?? ''} onChange={(event) => setNotes((current) => ({ ...current, [request.leave.id]: event.target.value }))} />
                    </label>
                    {needsOverride && (
                      <>
                        <label className="teacher-leave-override-check">
                          <input type="checkbox" checked={Boolean(overrideEnabled[request.leave.id])} onChange={(event) => setOverrideEnabled((current) => ({ ...current, [request.leave.id]: event.target.checked }))} />
                          Allow Admin quota override
                        </label>
                        {overrideEnabled[request.leave.id] && (
                          <label>
                            Required override reason
                            <textarea rows={2} minLength={2} maxLength={1000} value={overrideReasons[request.leave.id] ?? ''} onChange={(event) => setOverrideReasons((current) => ({ ...current, [request.leave.id]: event.target.value }))} />
                          </label>
                        )}
                      </>
                    )}
                    <button className="dashboard-primary-button" type="button" disabled={savingId === request.leave.id} onClick={() => void review(request, 'approved')}>
                      <CheckCircle2 size={15} /> {savingId === request.leave.id ? 'Saving…' : 'Approve'}
                    </button>
                    <button className="small-action" type="button" disabled={savingId === request.leave.id} onClick={() => void review(request, 'rejected')}>
                      <XCircle size={15} /> Reject
                    </button>
                  </div>
                )}
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}

export function AdminLeaveManagementModule({ profile }: { profile: UserProfile }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const activeTab: LeaveTab = searchParams.get('tab') === 'teacher' ? 'teacher' : 'student'
  const [month, setMonth] = useState(currentMonth)
  const [quotas, setQuotas] = useState<Record<LeaveQuotaRole, MonthlyLeaveQuota> | null>(null)
  const [studentBalances, setStudentBalances] = useState<MonthlyLeaveBalance[]>([])
  const [teacherBalances, setTeacherBalances] = useState<MonthlyLeaveBalance[]>([])
  const [quotaDraft, setQuotaDraft] = useState('')
  const [quotaDraftRole, setQuotaDraftRole] = useState<LeaveQuotaRole | null>(null)
  const [loading, setLoading] = useState(true)
  const [savingQuota, setSavingQuota] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const [notice, setNotice] = useState<Notice>(null)
  const role: LeaveQuotaRole = activeTab
  const quota = quotas?.[role]
  const balances = activeTab === 'student' ? studentBalances : teacherBalances
  const quotaInputValue = quotaDraftRole === role ? quotaDraft : String(quota?.monthlyDays ?? '')

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const nextQuotas = await loadMonthlyLeaveQuotas()
        const [students, teachers] = await Promise.all([
          loadMonthlyLeaveBalances('student', month, nextQuotas.student.monthlyDays),
          loadMonthlyLeaveBalances('teacher', month, nextQuotas.teacher.monthlyDays),
        ])
        if (!active) return
        setQuotas(nextQuotas)
        setStudentBalances(students)
        setTeacherBalances(teachers)
      } catch (error) {
        if (active) setNotice({ kind: 'error', text: message(error) })
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => { active = false }
  }, [month, refreshKey])

  async function saveQuota(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const value = Number(quotaInputValue)
    setSavingQuota(true)
    setNotice(null)
    try {
      const saved = await saveMonthlyLeaveQuota(role, value)
      setQuotas((current) => current ? { ...current, [role]: saved } : current)
      setQuotaDraftRole(role)
      setQuotaDraft(String(saved.monthlyDays))
      const nextBalances = await loadMonthlyLeaveBalances(role, month, saved.monthlyDays)
      if (role === 'student') setStudentBalances(nextBalances)
      else setTeacherBalances(nextBalances)
      setNotice({ kind: 'success', text: `${role === 'student' ? 'Student' : 'Teacher'} monthly leave quota saved.` })
    } catch (error) {
      setNotice({ kind: 'error', text: message(error) })
    } finally {
      setSavingQuota(false)
    }
  }

  return (
    <div className="attendance-module leave-management-module">
      <div className="attendance-heading">
        <div>
          <span className="attendance-kicker"><CalendarDays size={15} /> Leave management</span>
          <h2>Leave</h2>
          <p>Manage Student and Teacher leave requests, monthly allowances, and audited exceptions.</p>
        </div>
      </div>
      <Notice notice={notice} />
      <div className="attendance-section-tabs" role="tablist" aria-label="Leave sections">
        {(['student', 'teacher'] as const).map((tab) => (
          <button key={tab} type="button" role="tab" aria-selected={activeTab === tab} className={activeTab === tab ? 'attendance-section-tab active' : 'attendance-section-tab'} onClick={() => setSearchParams({ tab }, { replace: true })}>
            {tab === 'student' ? 'Student Leave' : 'Teacher Leave'}
          </button>
        ))}
      </div>
      {loading && !quota ? <div className="attendance-loading" role="status">Loading leave quotas…</div> : null}
      {loading && quota && <div className="attendance-loading" role="status">Refreshing monthly usage…</div>}
      {quota && (
        <>
          <section className="attendance-section">
            <div className="attendance-section-heading">
              <div><h3>Quota configuration</h3><p>Applies to each {role} per calendar month. Approved leave over quota requires a reasoned Admin override.</p></div>
            </div>
            <form className="attendance-filters" onSubmit={(event) => void saveQuota(event)}>
              <label>
                {role === 'student' ? 'Student' : 'Teacher'} days per month
                <input type="number" min="0" max="31" step="1" required value={quotaInputValue} onChange={(event) => {
                  setQuotaDraftRole(role)
                  setQuotaDraft(event.target.value)
                }} />
              </label>
              <div className="attendance-filter-actions">
                <button className="dashboard-primary-button" type="submit" disabled={savingQuota}>
                  <Save size={15} /> {savingQuota ? 'Saving…' : 'Save quota'}
                </button>
              </div>
            </form>
          </section>
          {activeTab === 'student' ? (
            <>
              <QuotaSummary role="student" quota={quota} balances={balances} month={month} onMonthChange={(value) => {
                setLoading(true)
                setNotice(null)
                setMonth(value)
              }} />
              <StudentLeaveModule
                profile={profile}
                role="admin"
                quotaContext={{
                  month,
                  monthlyDays: quota.monthlyDays,
                  usedDaysByPerson: Object.fromEntries(balances.map((item) => [item.id, item.usedDays])),
                }}
                onLeaveChanged={() => {
                  setLoading(true)
                  setRefreshKey((current) => current + 1)
                }}
              />
            </>
          ) : (
            <>
              <QuotaSummary role="teacher" quota={quota} balances={balances} month={month} onMonthChange={(value) => {
                setLoading(true)
                setNotice(null)
                setMonth(value)
              }} />
              <AdminTeacherLeaveQueue
                month={month}
                quota={quota.monthlyDays}
                balances={balances}
                onLeaveChanged={() => {
                  setLoading(true)
                  setRefreshKey((current) => current + 1)
                }}
              />
            </>
          )}
        </>
      )}
      {!loading && !quota && <div className="attendance-empty">Monthly quotas are unavailable. Run the quota migration and try again.</div>}
    </div>
  )
}

export function TeacherLeaveModule({ profile }: { profile: UserProfile }) {
  const [requests, setRequests] = useState<TeacherLeave[]>([])
  const [quota, setQuota] = useState<MonthlyLeaveQuota | null>(null)
  const [leaveDate, setLeaveDate] = useState(localDate())
  const [reason, setReason] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<Notice>(null)
  const month = leaveDate.slice(0, 7)

  const reload = useCallback(async () => {
    const [history, quotaRows] = await Promise.all([
      loadTeacherLeaveRequests(profile.id),
      loadMonthlyLeaveQuotas(),
    ])
    setRequests(history)
    setQuota(quotaRows.teacher)
  }, [profile.id])

  useEffect(() => {
    let active = true
    async function load() {
      setNotice(null)
      try {
        await reload()
      } catch (error) {
        if (active) setNotice({ kind: 'error', text: message(error) })
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => { active = false }
  }, [reload])

  const usedDays = useMemo(() => requests
    .filter((request) => request.status === 'approved' && request.leaveDate.startsWith(month))
    .length, [month, requests])
  const wouldExceed = Boolean(quota && usedDays + 1 > quota.monthlyDays)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setNotice(null)
    try {
      await submitTeacherLeaveRequest({ teacherId: profile.id, leaveDate, reason })
      setReason('')
      await reload()
      setNotice({ kind: 'success', text: 'Leave request submitted for Admin review.' })
    } catch (error) {
      setNotice({ kind: 'error', text: message(error) })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="attendance-module">
      <div className="attendance-heading">
        <div><span className="attendance-kicker"><CalendarDays size={15} /> Teacher leave</span><h2>My leave requests</h2><p>Submit leave and track Admin decisions and your monthly allowance.</p></div>
      </div>
      <Notice notice={notice} />
      {loading ? <div className="attendance-loading" role="status">Loading leave history…</div> : (
        <>
          {quota && (
            <section className="attendance-metrics">
              <article className="attendance-metric attendance-metric-teal"><span className="attendance-metric-label">Monthly quota</span><strong>{quota.monthlyDays} days</strong></article>
              <article className="attendance-metric attendance-metric-blue"><span className="attendance-metric-label">Approved this month</span><strong>{usedDays}</strong></article>
              <article className={`attendance-metric ${wouldExceed ? 'attendance-metric-amber' : 'attendance-metric-teal'}`}><span className="attendance-metric-label">Remaining</span><strong>{Math.max(0, quota.monthlyDays - usedDays)}</strong></article>
            </section>
          )}
          <section className="attendance-section">
            <div className="attendance-section-heading"><div><h3>Request leave</h3><p>Requests over your monthly allowance are flagged and require Admin review with an override reason.</p></div><ShieldCheck size={20} aria-hidden="true" /></div>
            <form className="attendance-filters" onSubmit={(event) => void submit(event)}>
              <label>Date<input type="date" required value={leaveDate} onChange={(event) => setLeaveDate(event.target.value)} /></label>
              <label className="student-leave-reason">Reason<textarea rows={3} minLength={2} maxLength={1000} required value={reason} onChange={(event) => setReason(event.target.value)} /></label>
              {wouldExceed && <p className="attendance-message attendance-message-error" role="alert">This request exceeds your {quota?.monthlyDays}-day monthly quota. An Admin override is required for approval.</p>}
              <div className="attendance-filter-actions"><button className="dashboard-primary-button" type="submit" disabled={saving}><Save size={15} /> {saving ? 'Submitting…' : 'Submit request'}</button></div>
            </form>
          </section>
          <section className="attendance-section">
            <div className="attendance-section-heading"><div><h3>Request history</h3><p>Approved requests are synchronized with your attendance record.</p></div></div>
            {requests.length === 0 ? <div className="attendance-empty">You have not submitted any leave requests.</div> : (
              <div className="attendance-table-wrap">
                <table className="attendance-table">
                  <thead><tr><th>Date</th><th>Reason</th><th>Status</th><th>Review note / override</th></tr></thead>
                  <tbody>{requests.map((request) => (
                    <tr key={request.id}>
                      <td>{formatDate(request.leaveDate)}</td>
                      <td>{request.reason}</td>
                      <td><StatusBadge status={request.status} /></td>
                      <td>{request.reviewNote ?? request.quotaOverrideReason ?? '—'}{request.quotaOverrideAt && <small> Admin quota override · {formatTimestamp(request.quotaOverrideAt)}</small>}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  )
}

