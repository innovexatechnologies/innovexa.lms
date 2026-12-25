import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  Activity,
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Clock3,
  FileClock,
  Save,
  ShieldCheck,
  Users,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { UserProfile } from '../lib/supabase'
import {
  loadApprovedAttendanceTeachers,
} from '../services/attendanceService'
import {
  checkInTeacher,
  checkOutTeacher,
  loadAdminTeacherAttendanceToday,
  loadAdminTeacherAttendanceRecords,
  loadAdminTeacherLeaves,
  loadAdminTeacherSchedules,
  loadTeacherAttendanceAudit,
  loadTeacherAttendanceHistory,
  loadTeacherAttendanceSummaries,
  loadTeacherAttendanceToday,
  overrideTeacherAttendance,
  removeTeacherLeave,
  saveTeacherLeave,
  saveTeacherSchedule,
  updateTeacherLeaveStatus,
} from '../services/teacherAttendanceService'
import type { AttendanceTeacher } from '../types/attendance'
import type {
  AutomatedTeacherAttendanceStatus,
  TeacherAttendanceAudit,
  TeacherAttendanceDailySummary,
  TeacherAttendanceRecord,
  TeacherAttendanceSummary,
  TeacherAttendanceToday,
  TeacherLeave,
  TeacherLeaveKind,
  TeacherLeaveStatus,
  TeacherSchedule,
} from '../types/teacherAttendance'

type AttendanceRole = 'admin' | 'teacher'
type Notice = { kind: 'error' | 'success'; text: string } | null

const attendanceStatuses: Array<{ value: AutomatedTeacherAttendanceStatus; label: string }> = [
  { value: 'present', label: 'Present' },
  { value: 'late', label: 'Late' },
  { value: 'absent', label: 'Absent' },
  { value: 'approved_leave', label: 'Approved leave' },
]

const weekdays = [
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
  { value: 7, label: 'Sun' },
]

function localDateValue(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function localMonthValue(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

function firstOfMonth(month: string): string {
  return `${month}-01`
}

function formatDate(value: string): string {
  const date = new Date(`${value}T12:00:00`)
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date)
}

function formatTime(value: string | null): string {
  if (!value) return '—'
  const [hours, minutes] = value.split(':')
  if (!hours || !minutes) return value
  const date = new Date()
  date.setHours(Number(hours), Number(minutes), 0, 0)
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date)
}

function formatTimestamp(value: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

function toDateTimeInput(value: string | null): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
  return local.toISOString().slice(0, 16)
}

function fromDateTimeInput(value: string): string | null {
  return value ? new Date(value).toISOString() : null
}

function statusLabel(status: string | null | undefined): string {
  if (!status) return 'Not checked in'
  return status.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

function formatPercent(value: number | null): string {
  return value === null ? '—' : `${value.toFixed(2)}%`
}

function formatDuration(minutes: number | null): string {
  if (minutes === null) return '—'
  const hours = Math.floor(minutes / 60)
  const remainingMinutes = minutes % 60
  return hours ? `${hours}h ${remainingMinutes}m` : `${remainingMinutes}m`
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'The attendance request failed. Please try again.'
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

function StatusBadge({ status }: { status: string | null | undefined }) {
  const normalized = status ?? 'unmarked'
  return (
    <span className={`attendance-status attendance-status-${normalized.replaceAll('_', '-')}`}>
      {statusLabel(status)}
    </span>
  )
}

function LoadingState() {
  return <div className="attendance-loading" role="status">Loading attendance…</div>
}

function Metric({
  icon: Icon,
  label,
  value,
}: {
  icon: LucideIcon
  label: string
  value: string | number
}) {
  return (
    <article className="attendance-metric">
      <span className="attendance-metric-icon"><Icon size={18} /></span>
      <span className="attendance-metric-label">{label}</span>
      <strong>{value}</strong>
    </article>
  )
}

function TeacherCheckInOut({ profile }: { profile: UserProfile }) {
  const [today, setToday] = useState<TeacherAttendanceToday | null>(null)
  const [history, setHistory] = useState<TeacherAttendanceRecord[]>([])
  const [summaries, setSummaries] = useState<TeacherAttendanceSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice>(null)

  const reload = useCallback(async () => {
    const [todayRecord, nextHistory, nextSummaries] = await Promise.all([
      loadTeacherAttendanceToday(),
      loadTeacherAttendanceHistory(profile.id),
      loadTeacherAttendanceSummaries(profile.id),
    ])
    setToday(todayRecord)
    setHistory(nextHistory)
    setSummaries(nextSummaries)
  }, [profile.id])

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setNotice(null)
      try {
        await reload()
      } catch (error) {
        if (active) setNotice({ kind: 'error', text: errorText(error) })
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => { active = false }
  }, [reload])

  const currentMonthSummary = summaries.find((item) =>
    item.attendanceMonth.startsWith(today?.attendanceDate.slice(0, 7) ?? localMonthValue()),
  )
  const completed = Boolean(today?.checkInAt && today.checkOutAt)
  const checkedIn = Boolean(today?.checkInAt && !today.checkOutAt)
  const onApprovedLeave = Boolean(today?.approvedLeave || today?.status === 'approved_leave')
  const onHoliday = Boolean(today?.holiday)
  const checkInDisabled = loading
    || busy
    || !today
    || !today.isScheduled
    || onApprovedLeave
    || onHoliday
    || Boolean(today.attendanceId)
  const checkOutDisabled = loading
    || busy
    || !today
    || !today.checkInAt
    || Boolean(today.checkOutAt)
    || onApprovedLeave
    || onHoliday

  let stateText = 'Not checked in'
  if (onApprovedLeave) stateText = 'On leave'
  else if (onHoliday) stateText = 'Holiday'
  else if (completed) stateText = `Completed today · ${formatDuration(today?.workedMinutes ?? null)}`
  else if (checkedIn) stateText = `Checked in · ${statusLabel(today?.status)}`
  else if (today?.status === 'absent') stateText = 'Absent'
  else if (today && !today.isScheduled) stateText = 'No shift scheduled today'

  async function runAction(action: 'check-in' | 'check-out') {
    setBusy(true)
    setNotice(null)
    try {
      if (action === 'check-in') await checkInTeacher()
      else await checkOutTeacher()
      await reload()
      setNotice({
        kind: 'success',
        text: action === 'check-in' ? 'Check-in recorded using server time.' : 'Check-out recorded using server time.',
      })
    } catch (error) {
      setNotice({ kind: 'error', text: errorText(error) })
      try {
        await reload()
      } catch (refreshError) {
        setNotice({ kind: 'error', text: `${errorText(error)} ${errorText(refreshError)}` })
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="attendance-module">
      <div className="attendance-heading">
        <div>
          <span className="attendance-kicker"><Clock3 size={15} /> My attendance</span>
          <h2>Teacher check-in / check-out</h2>
          <p>Attendance is recorded by Supabase server time and remains locked to today’s saved record.</p>
        </div>
        {today && (
          <StatusBadge status={
            onApprovedLeave ? 'approved_leave' : onHoliday ? 'holiday' : today.status
          } />
        )}
      </div>
      <Notice notice={notice} />
      {loading && <LoadingState />}
      {!loading && !today && (
        <div className="attendance-empty">Today’s attendance state is unavailable. Refresh or contact an administrator.</div>
      )}
      <>
        <section className="attendance-section teacher-attendance-checkin-card">
          <div className="attendance-section-heading">
            <div>
              <h3>{today ? formatDate(today.attendanceDate) : 'Today'}</h3>
              <p>{today ? stateText : loading ? 'Loading attendance state…' : 'Attendance state unavailable'}</p>
            </div>
            {today && <ShieldCheck size={22} aria-hidden="true" />}
          </div>
          <div className="teacher-attendance-shift">
            <span>Shift: <strong>{today?.shiftStart ? formatTime(today.shiftStart) : 'Not assigned'} – {formatTime(today?.shiftEnd ?? null)}</strong></span>
            <span>Grace period: <strong>{today?.graceMinutes === null || today?.graceMinutes === undefined ? '—' : `${today.graceMinutes} minutes`}</strong></span>
          </div>
          {today && (onApprovedLeave || onHoliday) ? (
            <div className="attendance-message attendance-message-warning">
              {onApprovedLeave ? 'You have approved leave today.' : 'The institute is closed for an approved holiday.'}
            </div>
          ) : today && !today.isScheduled ? (
            <div className="attendance-message attendance-message-warning">No shift is scheduled for today.</div>
          ) : null}
          <div className="teacher-attendance-actions">
            <button
              className="dashboard-primary-button"
              type="button"
              disabled={checkInDisabled}
              onClick={() => void runAction('check-in')}
            >
              <CheckCircle2 size={17} /> Check In
            </button>
            <button
              className="small-action"
              type="button"
              disabled={checkOutDisabled}
              onClick={() => void runAction('check-out')}
            >
              <Clock3 size={17} /> Check Out
            </button>
          </div>
          <p className="teacher-attendance-button-help">
            {loading
              ? 'Actions unlock after the database state loads.'
              : !today
                ? 'Attendance actions are unavailable until the database state can be loaded.'
                : completed
                  ? 'Both actions are locked for today.'
                  : checkedIn
                    ? 'Check-in is saved; check out once when your shift ends.'
                    : onApprovedLeave || onHoliday
                      ? 'Attendance actions are locked for this leave or holiday.'
                      : today.attendanceId
                        ? 'An attendance record already exists. Contact an Admin to correct it.'
                        : 'Check-in becomes available only on a scheduled working day.'}
          </p>
        </section>
        {today && (
          <>
            <section className="attendance-metrics">
              <Metric icon={Activity} label="This month attendance" value={formatPercent(currentMonthSummary?.attendancePercentage ?? null)} />
              <Metric icon={CalendarDays} label="Scheduled days" value={currentMonthSummary?.scheduledDays ?? 0} />
              <Metric icon={Users} label="Approved leave days" value={currentMonthSummary?.approvedLeaveDays ?? 0} />
            </section>

            <section className="attendance-section">
              <div className="attendance-section-heading">
                <div><h3>Attendance history</h3><p>Monthly rates come directly from the shared database summary view.</p></div>
              </div>
              {summaries.length > 0 && (
                <div className="attendance-table-wrap">
                  <table className="attendance-table">
                    <thead><tr><th>Month</th><th>Scheduled</th><th>Present</th><th>Late</th><th>Absent</th><th>Approved leave</th><th>Rate</th></tr></thead>
                    <tbody>{summaries.map((summary) => (
                      <tr key={summary.attendanceMonth}>
                        <td>{new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(new Date(`${summary.attendanceMonth}T12:00:00`))}</td>
                        <td>{summary.scheduledDays}</td>
                        <td>{summary.presentCount}</td>
                        <td>{summary.lateCount}</td>
                        <td>{summary.absentCount}</td>
                        <td>{summary.approvedLeaveDays}</td>
                        <td><strong>{formatPercent(summary.attendancePercentage)}</strong></td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              )}
              {history.length === 0 ? (
                <div className="attendance-empty">No attendance records have been recorded yet.</div>
              ) : (
                <div className="attendance-table-wrap">
                  <table className="attendance-table">
                    <thead><tr><th>Date</th><th>Status</th><th>Check-in</th><th>Check-out</th><th>Duration</th></tr></thead>
                    <tbody>{history.map((record) => (
                      <tr key={record.id}>
                        <td>{formatDate(record.attendanceDate)}</td>
                        <td><StatusBadge status={record.status} /></td>
                        <td>{formatTimestamp(record.checkInAt)}</td>
                        <td>{formatTimestamp(record.checkOutAt)}</td>
                        <td>{formatDuration(record.workedMinutes)}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </>
    </div>
  )
}

interface OverrideDraft {
  record: TeacherAttendanceRecord
  status: AutomatedTeacherAttendanceStatus
  checkInAt: string
  checkOutAt: string
  reason: string
  isNew: boolean
}

function AdminTeacherAttendance() {
  const [teachers, setTeachers] = useState<AttendanceTeacher[]>([])
  const [schedules, setSchedules] = useState<TeacherSchedule[]>([])
  const [leaves, setLeaves] = useState<TeacherLeave[]>([])
  const [records, setRecords] = useState<TeacherAttendanceRecord[]>([])
  const [dailySummary, setDailySummary] = useState<TeacherAttendanceDailySummary | null>(null)
  const [audits, setAudits] = useState<TeacherAttendanceAudit[]>([])
  const [summaries, setSummaries] = useState<TeacherAttendanceSummary[]>([])
  const [fromDate, setFromDate] = useState(localDateValue())
  const [toDate, setToDate] = useState(localDateValue())
  const [summaryMonth, setSummaryMonth] = useState(localMonthValue())
  const [teacherFilter, setTeacherFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState<AutomatedTeacherAttendanceStatus | ''>('')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<Notice>(null)
  const [override, setOverride] = useState<OverrideDraft | null>(null)
  const [scheduleTeacherId, setScheduleTeacherId] = useState('')
  const [scheduleStart, setScheduleStart] = useState('')
  const [scheduleEnd, setScheduleEnd] = useState('')
  const [scheduleGrace, setScheduleGrace] = useState('')
  const [scheduleDays, setScheduleDays] = useState<number[]>([])
  const [scheduleFrom, setScheduleFrom] = useState(localDateValue())
  const [scheduleTo, setScheduleTo] = useState('')
  const [leaveTeacherId, setLeaveTeacherId] = useState('')
  const [leaveDate, setLeaveDate] = useState(localDateValue())
  const [leaveKind, setLeaveKind] = useState<TeacherLeaveKind>('leave')
  const [leaveStatus, setLeaveStatus] = useState<TeacherLeaveStatus>('approved')
  const [leaveReason, setLeaveReason] = useState('')
  const [savingLeaveId, setSavingLeaveId] = useState('')
  const serverDateInitialized = useRef(false)

  const reload = useCallback(async () => {
    const [todayAttendance, nextTeachers, nextSchedules, nextLeaves, nextRecords, nextAudits, nextSummaries] = await Promise.all([
      loadAdminTeacherAttendanceToday(),
      loadApprovedAttendanceTeachers(),
      loadAdminTeacherSchedules(),
      loadAdminTeacherLeaves(),
      loadAdminTeacherAttendanceRecords({
        teacherId: teacherFilter === 'all' ? undefined : teacherFilter,
        startDate: fromDate || undefined,
        endDate: toDate || undefined,
        status: statusFilter,
      }),
      loadTeacherAttendanceAudit({
        teacherId: teacherFilter === 'all' ? undefined : teacherFilter,
        startDate: fromDate || undefined,
        endDate: toDate || undefined,
      }),
      loadTeacherAttendanceSummaries(undefined, firstOfMonth(summaryMonth)),
    ])
    setDailySummary(todayAttendance)
    if (!serverDateInitialized.current) {
      serverDateInitialized.current = true
      setFromDate(todayAttendance.attendanceDate)
      setToDate(todayAttendance.attendanceDate)
    }
    setTeachers(nextTeachers)
    setSchedules(nextSchedules)
    setLeaves(nextLeaves)
    setRecords(nextRecords)
    setAudits(nextAudits)
    setSummaries(nextSummaries)
    setScheduleTeacherId((current) =>
      nextTeachers.some((teacher) => teacher.id === current) ? current : nextTeachers[0]?.id ?? '',
    )
  }, [fromDate, statusFilter, summaryMonth, teacherFilter, toDate])

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setNotice(null)
      try {
        await reload()
      } catch (error) {
        if (active) setNotice({ kind: 'error', text: errorText(error) })
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => { active = false }
  }, [reload])

  const teacherById = useMemo(() => new Map(teachers.map((teacher) => [teacher.id, teacher])), [teachers])
  const filteredRecords = records.filter((record) => {
    const teacher = teacherById.get(record.teacherId)
    return `${teacher?.fullName ?? ''} ${teacher?.uniqueCode ?? ''}`
      .toLocaleLowerCase()
      .includes(search.trim().toLocaleLowerCase())
  })
  const todayPresent = dailySummary?.presentCount ?? 0
  const todayLate = dailySummary?.lateCount ?? 0
  const todayAbsent = dailySummary?.absentCount ?? 0

  async function refreshAfterChange(successMessage: string) {
    setLoading(true)
    setNotice(null)
    try {
      await reload()
      setNotice({ kind: 'success', text: successMessage })
    } catch (error) {
      setNotice({ kind: 'error', text: errorText(error) })
    } finally {
      setLoading(false)
    }
  }

  async function submitSchedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setNotice(null)
    try {
      await saveTeacherSchedule({
        teacherId: scheduleTeacherId,
        startTime: scheduleStart,
        endTime: scheduleEnd,
        graceMinutes: Number(scheduleGrace),
        activeDays: scheduleDays,
        effectiveFrom: scheduleFrom,
        effectiveTo: scheduleTo || null,
      })
      setScheduleStart('')
      setScheduleEnd('')
      setScheduleGrace('')
      setScheduleDays([])
      setScheduleFrom(localDateValue())
      setScheduleTo('')
      await refreshAfterChange('Teacher shift schedule saved.')
    } catch (error) {
      setNotice({ kind: 'error', text: errorText(error) })
    } finally {
      setSaving(false)
    }
  }

  async function submitLeave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setNotice(null)
    try {
      await saveTeacherLeave({
        teacherId: leaveKind === 'leave' ? leaveTeacherId : null,
        leaveDate,
        leaveKind,
        status: leaveStatus,
        reason: leaveReason,
      })
      setLeaveReason('')
      await refreshAfterChange('Leave or holiday record saved.')
    } catch (error) {
      setNotice({ kind: 'error', text: errorText(error) })
    } finally {
      setSaving(false)
    }
  }

  async function reviewLeave(leave: TeacherLeave, status: TeacherLeaveStatus) {
    setSavingLeaveId(leave.id)
    setNotice(null)
    try {
      await updateTeacherLeaveStatus(leave.id, status)
      await refreshAfterChange(`Leave record ${status}.`)
    } catch (error) {
      setNotice({ kind: 'error', text: errorText(error) })
    } finally {
      setSavingLeaveId('')
    }
  }

  async function deleteLeave(leave: TeacherLeave) {
    const label = leave.leaveKind === 'holiday' ? 'this holiday' : 'this leave'
    if (!window.confirm(`Delete ${label} on ${formatDate(leave.leaveDate)}?`)) return
    setSavingLeaveId(leave.id)
    setNotice(null)
    try {
      await removeTeacherLeave(leave.id)
      await refreshAfterChange('Leave or holiday record deleted.')
    } catch (error) {
      setNotice({ kind: 'error', text: errorText(error) })
    } finally {
      setSavingLeaveId('')
    }
  }

  async function submitOverride(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!override) return
    const isNew = override.isNew
    setSaving(true)
    setNotice(null)
    try {
      await overrideTeacherAttendance({
        teacherId: override.record.teacherId,
        attendanceDate: override.record.attendanceDate,
        status: override.status,
        checkInAt: fromDateTimeInput(override.checkInAt),
        checkOutAt: fromDateTimeInput(override.checkOutAt),
        reason: override.reason,
      })
      setOverride(null)
      await refreshAfterChange(isNew
        ? 'Attendance record created and added to the audit trail.'
        : 'Attendance override saved and added to the audit trail.')
    } catch (error) {
      setNotice({ kind: 'error', text: errorText(error) })
    } finally {
      setSaving(false)
    }
  }

  function openOverride(record: TeacherAttendanceRecord) {
    setOverride({
      record,
      status: record.status,
      checkInAt: toDateTimeInput(record.checkInAt),
      checkOutAt: toDateTimeInput(record.checkOutAt),
      reason: '',
      isNew: false,
    })
  }

  function openNewOverride() {
    if (teacherFilter === 'all') {
      setNotice({ kind: 'error', text: 'Select a specific Teacher before creating an attendance record.' })
      return
    }
    setOverride({
      record: {
        id: '',
        teacherId: teacherFilter,
        attendanceDate: fromDate || localDateValue(),
        status: 'absent',
        note: null,
        checkInAt: null,
        checkOutAt: null,
        workedMinutes: null,
        markSource: 'admin',
        markedBy: null,
        overriddenBy: null,
        overriddenAt: null,
        overrideReason: null,
        previousStatus: null,
        updatedAt: '',
      },
      status: 'absent',
      checkInAt: '',
      checkOutAt: '',
      reason: '',
      isNew: true,
    })
  }

  const scheduleSummary = (schedule: TeacherSchedule) =>
    weekdays.filter((day) => schedule.activeDays.includes(day.value)).map((day) => day.label).join(', ')

  return (
    <div className="attendance-module">
      <div className="attendance-heading">
        <div>
          <span className="attendance-kicker"><Users size={15} /> Admin workforce</span>
          <h2>Automated Teacher attendance</h2>
          <p>Assign dynamic shifts, manage approved leave, review attendance and audit every override.</p>
        </div>
      </div>
      <Notice notice={notice} />

      <section className="attendance-section">
        <div className="attendance-section-heading">
          <div><h3>Assign shift schedule</h3><p>Set the working times, grace period, weekdays and effective dates for each approved Teacher.</p></div>
        </div>
        {teachers.length === 0 ? <div className="attendance-empty">No approved Teacher accounts are available.</div> : (
          <form className="attendance-filters teacher-attendance-form" onSubmit={(event) => void submitSchedule(event)}>
            <label>
              Teacher
              <select value={scheduleTeacherId} required onChange={(event) => setScheduleTeacherId(event.target.value)}>
                {teachers.map((teacher) => <option value={teacher.id} key={teacher.id}>{teacher.fullName} · {teacher.uniqueCode ?? 'No code'}</option>)}
              </select>
            </label>
            <label>Shift starts<input type="time" value={scheduleStart} required onChange={(event) => setScheduleStart(event.target.value)} /></label>
            <label>Shift ends<input type="time" value={scheduleEnd} required onChange={(event) => setScheduleEnd(event.target.value)} /></label>
            <label>Grace period (minutes)<input type="number" min="0" max="720" step="1" value={scheduleGrace} required onChange={(event) => setScheduleGrace(event.target.value)} /></label>
            <label>Effective from<input type="date" value={scheduleFrom} required onChange={(event) => setScheduleFrom(event.target.value)} /></label>
            <label>Effective to (optional)<input type="date" min={scheduleFrom} value={scheduleTo} onChange={(event) => setScheduleTo(event.target.value)} /></label>
            <fieldset className="teacher-attendance-weekdays">
              <legend>Active weekdays</legend>
              {weekdays.map((day) => (
                <label key={day.value}>
                  <input
                    type="checkbox"
                    checked={scheduleDays.includes(day.value)}
                    onChange={() => setScheduleDays((current) => current.includes(day.value)
                      ? current.filter((value) => value !== day.value)
                      : [...current, day.value].sort((left, right) => left - right))}
                  />
                  {day.label}
                </label>
              ))}
            </fieldset>
            <div className="attendance-filter-actions">
              <button className="dashboard-primary-button" type="submit" disabled={saving || loading}>
                <Save size={15} /> {saving ? 'Saving…' : 'Save schedule'}
              </button>
            </div>
          </form>
        )}
        {schedules.length > 0 && (
          <div className="attendance-table-wrap">
            <table className="attendance-table">
              <thead><tr><th>Teacher</th><th>Shift</th><th>Grace</th><th>Days</th><th>Effective period</th></tr></thead>
              <tbody>{schedules.map((schedule) => {
                const teacher = teacherById.get(schedule.teacherId)
                return (
                  <tr key={schedule.id}>
                    <td><strong>{teacher?.fullName ?? 'Teacher'}</strong><small>{teacher?.uniqueCode ?? '—'}</small></td>
                    <td>{formatTime(schedule.startTime)} – {formatTime(schedule.endTime)}</td>
                    <td>{schedule.graceMinutes} min</td>
                    <td>{scheduleSummary(schedule)}</td>
                    <td>{formatDate(schedule.effectiveFrom)} – {schedule.effectiveTo ? formatDate(schedule.effectiveTo) : 'Ongoing'}</td>
                  </tr>
                )
              })}</tbody>
            </table>
          </div>
        )}
      </section>

      <section className="attendance-section">
        <div className="attendance-section-heading">
          <div><h3>Manage leave and holidays</h3><p>Only approved leave and holidays pause check-in and are excluded from the scheduled-day denominator.</p></div>
        </div>
        <form className="attendance-filters" onSubmit={(event) => void submitLeave(event)}>
          <label>
            Record type
            <select value={leaveKind} onChange={(event) => setLeaveKind(event.target.value as TeacherLeaveKind)}>
              <option value="leave">Teacher leave</option>
              <option value="holiday">Institute holiday</option>
            </select>
          </label>
          {leaveKind === 'leave' && (
            <label>
              Teacher
              <select value={leaveTeacherId} required onChange={(event) => setLeaveTeacherId(event.target.value)}>
                <option value="">Select Teacher</option>
                {teachers.map((teacher) => <option value={teacher.id} key={teacher.id}>{teacher.fullName} · {teacher.uniqueCode ?? 'No code'}</option>)}
              </select>
            </label>
          )}
          <label>Date<input type="date" value={leaveDate} required onChange={(event) => setLeaveDate(event.target.value)} /></label>
          <label>
            Status
            <select value={leaveStatus} onChange={(event) => setLeaveStatus(event.target.value as TeacherLeaveStatus)}>
              <option value="approved">Approved</option>
              <option value="pending">Pending</option>
              <option value="rejected">Rejected</option>
            </select>
          </label>
          <label className="teacher-attendance-reason-field">Reason<input value={leaveReason} minLength={2} maxLength={1000} required onChange={(event) => setLeaveReason(event.target.value)} /></label>
          <div className="attendance-filter-actions">
            <button className="dashboard-primary-button" type="submit" disabled={saving || loading}>
              <Save size={15} /> Save leave / holiday
            </button>
          </div>
        </form>
        {leaves.length === 0 ? (
          <div className="attendance-empty">No leave or holiday records are configured.</div>
        ) : (
          <div className="attendance-table-wrap">
            <table className="attendance-table">
              <thead><tr><th>Date</th><th>Type</th><th>Teacher</th><th>Status</th><th>Reason</th><th>Actions</th></tr></thead>
              <tbody>{leaves.map((leave) => (
                <tr key={leave.id}>
                  <td>{formatDate(leave.leaveDate)}</td>
                  <td>{leave.leaveKind === 'holiday' ? 'Institute holiday' : 'Teacher leave'}</td>
                  <td>{leave.teacherId ? `${teacherById.get(leave.teacherId)?.fullName ?? 'Teacher'} · ${teacherById.get(leave.teacherId)?.uniqueCode ?? '—'}` : 'All teachers'}</td>
                  <td><StatusBadge status={leave.status} /></td>
                  <td>{leave.reason}</td>
                  <td className="teacher-attendance-row-actions">
                    {leave.status !== 'approved' && <button className="small-action" type="button" disabled={savingLeaveId === leave.id} onClick={() => void reviewLeave(leave, 'approved')}>Approve</button>}
                    {leave.status !== 'rejected' && <button className="small-action" type="button" disabled={savingLeaveId === leave.id} onClick={() => void reviewLeave(leave, 'rejected')}>Reject</button>}
                    <button className="small-action" type="button" disabled={savingLeaveId === leave.id} onClick={() => void deleteLeave(leave)}>Delete</button>
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>

      <section className="attendance-section">
        <div className="attendance-section-heading">
          <div><h3>Monthly summary</h3><p>Database view counts late as present and excludes approved leave from the denominator.</p></div>
          <label className="teacher-attendance-month-filter">Month<input type="month" value={summaryMonth} onChange={(event) => setSummaryMonth(event.target.value)} /></label>
        </div>
        {summaries.length === 0 ? <div className="attendance-empty">No scheduled attendance days are available for this month.</div> : (
          <div className="attendance-table-wrap">
            <table className="attendance-table">
              <thead><tr><th>Teacher</th><th>Unique code</th><th>Scheduled</th><th>Present</th><th>Late</th><th>Absent</th><th>Approved leave</th><th>Worked</th><th>Rate</th></tr></thead>
              <tbody>{summaries.map((summary) => (
                <tr key={summary.teacherId}>
                  <td>{summary.teacherName}</td>
                  <td>{summary.teacherUniqueCode ?? '—'}</td>
                  <td>{summary.scheduledDays}</td>
                  <td>{summary.presentCount}</td>
                  <td>{summary.lateCount}</td>
                  <td>{summary.absentCount}</td>
                  <td>{summary.approvedLeaveDays}</td>
                  <td>{formatDuration(summary.workedMinutes)}</td>
                  <td><strong>{formatPercent(summary.attendancePercentage)}</strong></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>

      <section className="attendance-section">
        <div className="attendance-section-heading">
          <div><h3>Attendance register and overrides</h3><p>Filter by Teacher, date range and status. Every override is recorded in the audit log.</p></div>
        </div>
        <div className="attendance-filters">
          <label>
            Teacher
            <select value={teacherFilter} onChange={(event) => setTeacherFilter(event.target.value)}>
              <option value="all">All Teachers</option>
              {teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.fullName} · {teacher.uniqueCode ?? 'No code'}</option>)}
            </select>
          </label>
          <label>From<input type="date" value={fromDate} max={toDate || undefined} onChange={(event) => setFromDate(event.target.value)} /></label>
          <label>To<input type="date" value={toDate} min={fromDate || undefined} onChange={(event) => setToDate(event.target.value)} /></label>
          <label>
            Status
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as AutomatedTeacherAttendanceStatus | '')}>
              <option value="">All statuses</option>
              {attendanceStatuses.map((status) => <option key={status.value} value={status.value}>{status.label}</option>)}
            </select>
          </label>
          <label className="attendance-search-label">Search Teacher<input value={search} placeholder="Name or INX-TCH code" onChange={(event) => setSearch(event.target.value)} /></label>
        </div>
        <div className="attendance-filter-actions">
          <button
            className="small-action"
            type="button"
            disabled={loading || teacherFilter === 'all'}
            onClick={openNewOverride}
          >
            <FileClock size={15} /> Add missing attendance
          </button>
        </div>
        <div className="attendance-metrics">
          <Metric icon={CheckCircle2} label="Present today" value={todayPresent} />
          <Metric icon={Clock3} label="Late today" value={todayLate} />
          <Metric icon={AlertTriangle} label="Absent today" value={todayAbsent} />
        </div>
        {loading ? <LoadingState /> : filteredRecords.length === 0 ? (
          <div className="attendance-empty">No attendance records match these filters.</div>
        ) : (
          <div className="attendance-table-wrap">
            <table className="attendance-table">
              <thead><tr><th>Teacher</th><th>Unique code</th><th>Date</th><th>Status</th><th>Check-in</th><th>Check-out</th><th>Duration</th><th>Source</th><th>Override</th><th>Action</th></tr></thead>
              <tbody>{filteredRecords.map((record) => {
                const teacher = teacherById.get(record.teacherId)
                return (
                  <tr key={record.id}>
                    <td>{teacher?.fullName ?? 'Teacher'}</td>
                    <td>{teacher?.uniqueCode ?? '—'}</td>
                    <td>{formatDate(record.attendanceDate)}</td>
                    <td><StatusBadge status={record.status} /></td>
                    <td>{formatTimestamp(record.checkInAt)}</td>
                    <td>{formatTimestamp(record.checkOutAt)}</td>
                    <td>{formatDuration(record.workedMinutes)}</td>
                    <td>{record.markSource}</td>
                    <td>{record.overriddenAt ? `${formatTimestamp(record.overriddenAt)} · ${record.overrideReason ?? ''}` : '—'}</td>
                    <td><button className="small-action" type="button" onClick={() => openOverride(record)}>Edit / override</button></td>
                  </tr>
                )
              })}</tbody>
            </table>
          </div>
        )}
        {filteredRecords.length === 0 && !loading && (
          <p className="attendance-section-heading"><FileClock size={16} /> Use an attendance override to create a missing historical record.</p>
        )}
      </section>

      <section className="attendance-section">
        <div className="attendance-section-heading">
          <div><h3>Override audit trail</h3><p>Previous values, the Admin reason and the resulting status are retained for every change.</p></div>
        </div>
        {audits.length === 0 ? <div className="attendance-empty">No Admin attendance overrides match this date range.</div> : (
          <div className="attendance-table-wrap">
            <table className="attendance-table">
              <thead><tr><th>Teacher</th><th>Unique code</th><th>Date</th><th>Previous</th><th>New</th><th>Admin / time</th><th>Reason</th></tr></thead>
              <tbody>{audits.map((audit) => {
                const teacher = teacherById.get(audit.teacherId)
                return (
                  <tr key={audit.id}>
                    <td>{teacher?.fullName ?? 'Teacher'}</td>
                    <td>{teacher?.uniqueCode ?? '—'}</td>
                    <td>{formatDate(audit.attendanceDate)}</td>
                    <td>{statusLabel(audit.previousStatus)}</td>
                    <td>{statusLabel(audit.newStatus)}</td>
                    <td>{audit.overriddenByName ?? 'Admin'} · {formatTimestamp(audit.overriddenAt)}</td>
                    <td>{audit.overrideReason}</td>
                  </tr>
                )
              })}</tbody>
            </table>
          </div>
        )}
      </section>

      {override && (
        <div className="teacher-attendance-modal-backdrop">
          <form className="teacher-attendance-modal" role="dialog" aria-modal="true" aria-labelledby="teacher-attendance-override-title" onSubmit={(event) => void submitOverride(event)}>
            <div className="attendance-section-heading">
              <div><h3 id="teacher-attendance-override-title">{override.isNew ? 'Add attendance record' : 'Override attendance'}</h3><p>{teacherById.get(override.record.teacherId)?.fullName ?? 'Teacher'}</p></div>
            </div>
            {override.isNew && (
              <label>
                Attendance date
                <input
                  type="date"
                  required
                  value={override.record.attendanceDate}
                  onChange={(event) => setOverride((current) => current
                    ? { ...current, record: { ...current.record, attendanceDate: event.target.value } }
                    : current)}
                />
              </label>
            )}
            <label>
              Status
              <select value={override.status} onChange={(event) => setOverride((current) => current
                ? { ...current, status: event.target.value as AutomatedTeacherAttendanceStatus }
                : current)}>
                {attendanceStatuses.map((status) => <option key={status.value} value={status.value}>{status.label}</option>)}
              </select>
            </label>
            <label>Check-in time<input type="datetime-local" value={override.checkInAt} onChange={(event) => setOverride((current) => current ? { ...current, checkInAt: event.target.value } : current)} /></label>
            <label>Check-out time<input type="datetime-local" value={override.checkOutAt} onChange={(event) => setOverride((current) => current ? { ...current, checkOutAt: event.target.value } : current)} /></label>
            <label>Required override reason<textarea value={override.reason} minLength={2} maxLength={1000} required rows={3} onChange={(event) => setOverride((current) => current ? { ...current, reason: event.target.value } : current)} /></label>
            <div className="teacher-attendance-modal-actions">
              <button className="small-action" type="button" disabled={saving} onClick={() => setOverride(null)}>Cancel</button>
              <button className="dashboard-primary-button" type="submit" disabled={saving}>
                <Save size={15} /> {saving ? 'Saving…' : 'Save audited override'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}

export function TeacherAttendancePortalModule({
  profile,
  role,
}: {
  profile: UserProfile
  role: AttendanceRole
}) {
  return role === 'admin'
    ? <AdminTeacherAttendance />
    : <TeacherCheckInOut profile={profile} />
}
