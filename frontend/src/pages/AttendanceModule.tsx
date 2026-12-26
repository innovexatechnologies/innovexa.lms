import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Save,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import type { UserProfile, PortalRole } from '../lib/supabase'
import {
  loadAdminStudentAttendanceRecords,
  loadAttendanceCourses,
  loadApprovedAttendanceStudents,
  loadCourseAttendanceForDate,
  loadStudentAttendanceHistory,
  saveStudentAttendance,
} from '../services/attendanceService'
import {
  loadApprovedStudentLeaveIds,
  loadStudentAttendanceSummaries,
} from '../services/studentLeaveService'
import type {
  AttendanceCourse,
  AttendanceDraft,
  AttendanceStudent,
  StudentAttendanceRecord,
  StudentAttendanceStatus,
} from '../types/attendance'
import type { StudentAttendanceSummary } from '../types/studentLeave'
import {
  isRecentTeacherAttendanceDate,
  utcDateAtOffset,
} from '../utils/attendanceDates'
import { TeacherAttendancePortalModule } from './TeacherAttendancePortalModule'

export type AttendanceSection =
  | 'attendance'
  | 'my-attendance'
  | 'student-attendance'
  | 'teacher-attendance'

interface AttendanceModuleProps {
  profile: UserProfile
  role: PortalRole
  section: AttendanceSection
}

const studentStatuses: Array<{ value: StudentAttendanceStatus; label: string }> = [
  { value: 'present', label: 'Present' },
  { value: 'absent', label: 'Absent' },
  { value: 'late', label: 'Late' },
  { value: 'excused', label: 'Excused' },
]

function studentStatusFromSelect(value: string): StudentAttendanceStatus | '' {
  return studentStatuses.find((option) => option.value === value)?.value ?? ''
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Attendance could not be loaded. Please try again.'
}

function formattedPercentage(value: number | null): string {
  return value === null ? '—' : `${value}%`
}

function displayDate(value: string): string {
  const date = new Date(`${value}T12:00:00`)
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date)
}

function statusLabel(value: string | null | undefined): string {
  if (!value) return 'Not marked yet'
  if (value === 'leave') return 'Approved leave'
  return value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

function StatusBadge({ status }: { status: string | null | undefined }) {
  const normalized = status ?? 'unmarked'
  return (
    <span className={`attendance-status attendance-status-${normalized.replaceAll('_', '-')}`}>
      {statusLabel(status)}
    </span>
  )
}

function AttendanceNotice({
  error,
  notice,
}: {
  error: string
  notice: string
}) {
  return (
    <>
      {error && <div className="attendance-message attendance-message-error" role="alert">{error}</div>}
      {notice && <div className="attendance-message attendance-message-success" role="status">{notice}</div>}
    </>
  )
}

function LoadingState() {
  return (
    <div className="attendance-loading" role="status">
      <span className="loading-spinner" />
      Loading attendance…
    </div>
  )
}

function MetricCard({
  icon: Icon,
  label,
  value,
  tone = 'teal',
}: {
  icon: LucideIcon
  label: string
  value: string | number
  tone?: string
}) {
  return (
    <article className={`attendance-metric attendance-metric-${tone}`}>
      <span className="attendance-metric-icon"><Icon size={18} /></span>
      <span className="attendance-metric-label">{label}</span>
      <strong>{value}</strong>
    </article>
  )
}

function StudentAttendance({ profile }: { profile: UserProfile }) {
  const [courses, setCourses] = useState<AttendanceCourse[]>([])
  const [records, setRecords] = useState<StudentAttendanceRecord[]>([])
  const [summaries, setSummaries] = useState<StudentAttendanceSummary[]>([])
  const [todayRecords, setTodayRecords] = useState<StudentAttendanceRecord[]>([])
  const [courseFilter, setCourseFilter] = useState('all')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setError('')
      try {
        const [nextCourses, nextRecords, today, nextSummaries] = await Promise.all([
          loadAttendanceCourses('student', profile.id),
          loadStudentAttendanceHistory(profile.id),
          loadStudentAttendanceHistory(profile.id, {
            startDate: utcDateAtOffset(),
            endDate: utcDateAtOffset(),
          }),
          loadStudentAttendanceSummaries({ studentId: profile.id }),
        ])
        if (!active) return
        setCourses(nextCourses)
        setRecords(nextRecords)
        setTodayRecords(today)
        setSummaries(nextSummaries)
      } catch (loadError) {
        if (active) setError(errorMessage(loadError))
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => { active = false }
  }, [profile.id])

  const visibleRecords = useMemo(() => records.filter((record) =>
    (courseFilter === 'all' || record.courseId === courseFilter)
    && (!startDate || record.attendanceDate >= startDate)
    && (!endDate || record.attendanceDate <= endDate),
  ), [courseFilter, endDate, records, startDate])

  const courseStatistics = useMemo(() => {
    const grouped = new Map<string, StudentAttendanceSummary>()
    for (const summary of summaries) {
      if (summary.courseId) grouped.set(summary.courseId, summary)
    }
    return courses.map((course) => {
      const summary = grouped.get(course.id)
      return {
        id: course.id,
        title: course.title,
        total: summary?.totalClasses ?? 0,
        approvedLeaveDays: summary?.approvedLeaveDays ?? 0,
        rate: summary?.attendancePercentage ?? null,
      }
    })
  }, [courses, summaries])

  const overallSummary = summaries.find((summary) => summary.courseId === null)
  const overallRate = overallSummary?.attendancePercentage ?? null
  const todayByCourse = new Map(todayRecords.map((record) => [record.courseId, record.status]))

  return (
    <div className="attendance-module">
      <div className="attendance-heading">
        <div>
          <span className="attendance-kicker"><CalendarDays size={15} /> Student attendance</span>
          <h2>Attendance</h2>
          <p>Your daily status and attendance history across enrolled courses.</p>
        </div>
      </div>
      <AttendanceNotice error={error} notice="" />
      {loading ? <LoadingState /> : (
        <>
          <section className="attendance-today-section">
            <div className="attendance-section-heading">
              <div>
                <h3>Today's status</h3>
                <p>{displayDate(utcDateAtOffset())}</p>
              </div>
            </div>
            {courses.length === 0 ? (
              <div className="attendance-empty">Approved course enrollments will appear here.</div>
            ) : (
              <div className="attendance-course-status-grid">
                {courses.map((course) => (
                  <article className="attendance-course-status" key={course.id}>
                    <span>{course.title}</span>
                    <StatusBadge status={todayByCourse.get(course.id)} />
                  </article>
                ))}
              </div>
            )}
          </section>

          <section className="attendance-metrics">
            <MetricCard icon={Activity} label="Overall attendance" value={formattedPercentage(overallRate)} />
            <MetricCard icon={ClipboardCheck} label="Marked classes" value={overallSummary?.totalClasses ?? records.length} tone="blue" />
            <MetricCard
              icon={AlertTriangle}
              label="Courses below 75%"
              value={courseStatistics.filter((item) => item.rate !== null && item.rate < 75).length}
              tone="amber"
            />
          </section>

          <section className="attendance-section">
            <div className="attendance-section-heading">
              <div>
                <h3>Course progress</h3>
                <p>Late counts as present; approved leave days are excluded from the denominator.</p>
              </div>
            </div>
            {courseStatistics.length === 0 ? (
              <div className="attendance-empty">No enrolled courses to summarize yet.</div>
            ) : (
              <div className="attendance-course-progress-grid">
                {courseStatistics.map((course) => (
                  <article className="attendance-course-progress" key={course.id}>
                    <div>
                      <strong>{course.title}</strong>
                      <span>{course.total} classes · {course.approvedLeaveDays} approved leave day{course.approvedLeaveDays === 1 ? '' : 's'}</span>
                    </div>
                    <StatusBadge status={
                      course.rate === null
                        ? null
                        : course.rate < 75
                          ? 'low_attendance'
                          : 'on_track'
                    } />
                    <strong className={course.rate !== null && course.rate < 75 ? 'attendance-low-rate' : ''}>
                      {formattedPercentage(course.rate)}
                    </strong>
                  </article>
                ))}
              </div>
            )}
          </section>

          <section className="attendance-section">
            <div className="attendance-section-heading">
              <div>
                <h3>Attendance history</h3>
                <p>Filter records by course and date.</p>
              </div>
            </div>
            <div className="attendance-filters">
              <label>
                Course
                <select value={courseFilter} onChange={(event) => setCourseFilter(event.target.value)}>
                  <option value="all">All courses</option>
                  {courses.map((course) => <option key={course.id} value={course.id}>{course.title}</option>)}
                </select>
              </label>
              <label>
                From
                <input type="date" value={startDate} max={endDate || undefined} onChange={(event) => setStartDate(event.target.value)} />
              </label>
              <label>
                To
                <input type="date" value={endDate} min={startDate || undefined} onChange={(event) => setEndDate(event.target.value)} />
              </label>
            </div>
            {visibleRecords.length === 0 ? (
              <div className="attendance-empty">No attendance records match these filters.</div>
            ) : (
              <div className="attendance-table-wrap">
                <table className="attendance-table">
                  <thead><tr><th>Date</th><th>Course</th><th>Status</th><th>Note</th></tr></thead>
                  <tbody>
                    {visibleRecords.map((record) => (
                      <tr key={record.id}>
                        <td>{displayDate(record.attendanceDate)}</td>
                        <td>{record.courseTitle}</td>
                        <td><StatusBadge status={record.status} /></td>
                        <td>{record.note || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  )
}

function TeacherMarkAttendance({ profile }: { profile: UserProfile }) {
  const [searchParams] = useSearchParams()
  const [courses, setCourses] = useState<AttendanceCourse[]>([])
  const [courseId, setCourseId] = useState(searchParams.get('courseId') ?? '')
  const [attendanceDate, setAttendanceDate] = useState(utcDateAtOffset())
  const [students, setStudents] = useState<AttendanceStudent[]>([])
  const [drafts, setDrafts] = useState<Record<string, AttendanceDraft>>({})
  const [courseSummaries, setCourseSummaries] = useState<StudentAttendanceSummary[]>([])
  const [approvedLeaveStudentIds, setApprovedLeaveStudentIds] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let active = true
    loadAttendanceCourses('teacher', profile.id).then((nextCourses) => {
      if (!active) return
      setCourses(nextCourses)
      setCourseId((current) =>
        nextCourses.some((course) => course.id === current) ? current : nextCourses[0]?.id ?? '',
      )
      if (!nextCourses.length) setLoading(false)
    }).catch((loadError: unknown) => {
      if (active) {
        setError(errorMessage(loadError))
        setLoading(false)
      }
    })
    return () => { active = false }
  }, [profile.id])

  const loadRoster = useCallback(async () => {
    if (!courseId) {
      return {
        students: [] as AttendanceStudent[],
        drafts: {} as Record<string, AttendanceDraft>,
        approvedLeaveIds: [] as string[],
        summaries: [] as StudentAttendanceSummary[],
      }
    }
    const [roster, attendance, summaries] = await Promise.all([
      loadApprovedAttendanceStudents(courseId),
      loadCourseAttendanceForDate(courseId, attendanceDate),
      loadStudentAttendanceSummaries({ courseId }),
    ])
    const approvedLeaveIds = await loadApprovedStudentLeaveIds(
      courseId,
      attendanceDate,
      roster.map((student) => student.id),
    )
    const approvedLeaveIdSet = new Set(approvedLeaveIds)
    const recordByStudent = new Map(attendance.map((record) => [record.studentId, record]))
    const nextDrafts: Record<string, AttendanceDraft> = {}
    for (const student of roster) {
      const existing = recordByStudent.get(student.id)
      nextDrafts[student.id] = {
        status: existing?.status ?? (approvedLeaveIdSet.has(student.id) ? 'leave' : ''),
        note: existing?.note ?? '',
      }
    }
    return { students: roster, drafts: nextDrafts, approvedLeaveIds, summaries }
  }, [attendanceDate, courseId])

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const result = await loadRoster()
        if (!active) return
        setStudents(result.students)
        setDrafts(result.drafts)
        setApprovedLeaveStudentIds(new Set(result.approvedLeaveIds))
        setCourseSummaries(result.summaries)
      } catch (loadError) {
        if (active) setError(errorMessage(loadError))
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => { active = false }
  }, [loadRoster])

  const editable = isRecentTeacherAttendanceDate(attendanceDate)
  const markedCount = Object.values(drafts).filter((draft) => draft.status !== '').length

  function updateDraft(studentId: string, patch: Partial<AttendanceDraft>) {
    setDrafts((current) => ({
      ...current,
      [studentId]: { ...current[studentId], ...patch },
    }))
    setNotice('')
  }

  async function save() {
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const records = students.flatMap((student) => {
        const draft = drafts[student.id]
        return draft?.status ? [{
          studentId: student.id,
          status: draft.status,
          note: draft.note,
        }] : []
      })
      await saveStudentAttendance({
        courseId,
        attendanceDate,
        markedBy: profile.id,
        actorRole: 'teacher',
        records,
      })
      setNotice(`Attendance saved for ${records.length} student${records.length === 1 ? '' : 's'}.`)
      setLoading(true)
      const result = await loadRoster()
      setStudents(result.students)
      setDrafts(result.drafts)
      setApprovedLeaveStudentIds(new Set(result.approvedLeaveIds))
      setCourseSummaries(result.summaries)
      setLoading(false)
    } catch (saveError) {
      setError(errorMessage(saveError))
    } finally {
      setLoading(false)
      setSaving(false)
    }
  }

  return (
    <div className="attendance-module">
      <div className="attendance-heading">
        <div>
          <span className="attendance-kicker"><ClipboardCheck size={15} /> Course attendance</span>
          <h2>Mark student attendance</h2>
          <p>Manage the roster for courses assigned to your teacher account.</p>
        </div>
      </div>
      <AttendanceNotice error={error} notice={notice} />
      <div className="attendance-filters attendance-mark-filters">
        <label>
          Assigned course
          <select value={courseId} onChange={(event) => {
            setLoading(true)
            setError('')
            setCourseId(event.target.value)
          }} disabled={loading || !courses.length}>
            {courses.length === 0 && <option value="">No assigned courses</option>}
            {courses.map((course) => <option key={course.id} value={course.id}>{course.title}</option>)}
          </select>
        </label>
        <label>
          Attendance date
          <input type="date" value={attendanceDate} max={utcDateAtOffset()} onChange={(event) => {
            setLoading(true)
            setError('')
            setAttendanceDate(event.target.value)
          }} />
        </label>
        <div className="attendance-filter-actions">
          <button
            className="small-action"
            type="button"
            disabled={!editable || loading || students.length === 0}
            onClick={() => {
              setDrafts(Object.fromEntries(students.map((student) => [
                student.id,
                {
                  status: approvedLeaveStudentIds.has(student.id) ? 'leave' : 'present',
                  note: drafts[student.id]?.note ?? '',
                },
              ])))
              setNotice('')
            }}
          >
            <CheckCircle2 size={15} /> Mark all present
          </button>
          <button className="dashboard-primary-button" type="button" disabled={!editable || saving || loading || !markedCount} onClick={() => void save()}>
            <Save size={15} /> {saving ? 'Saving…' : 'Save attendance'}
          </button>
        </div>
      </div>
      {!editable && (
        <div className="attendance-message attendance-message-warning">
          This date is read-only. Teachers can mark or edit attendance for today and yesterday; contact an administrator to correct older records.
        </div>
      )}
      {loading ? <LoadingState /> : !courseId ? (
        <div className="attendance-empty">No courses are currently assigned to your account.</div>
      ) : students.length === 0 ? (
        <div className="attendance-empty">No approved students are enrolled in this course yet.</div>
      ) : (
        <div className="attendance-table-wrap">
          <table className="attendance-table">
            <thead><tr><th>Student</th><th>Unique code</th><th>Attendance rate</th><th>Status</th><th>Note</th></tr></thead>
            <tbody>
              {students.map((student) => (
                <tr key={student.id}>
                  <td><strong>{student.fullName}</strong><small>{student.email}</small></td>
                  <td>{student.uniqueCode ?? '—'}</td>
                  <td>
                    {formattedPercentage(courseSummaries.find((summary) =>
                      summary.studentId === student.id && summary.courseId === courseId,
                    )?.attendancePercentage ?? null)}
                  </td>
                  <td>
                    <select
                      aria-label={`Attendance status for ${student.fullName}`}
                      value={drafts[student.id]?.status ?? ''}
                      disabled={!editable || approvedLeaveStudentIds.has(student.id)}
                      onChange={(event) => updateDraft(student.id, { status: studentStatusFromSelect(event.target.value) })}
                    >
                      <option value="">Not marked</option>
                      {studentStatuses.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                      {approvedLeaveStudentIds.has(student.id) && <option value="leave">Approved leave</option>}
                    </select>
                  </td>
                  <td>
                    <input
                      aria-label={`Attendance note for ${student.fullName}`}
                      maxLength={500}
                      value={drafts[student.id]?.note ?? ''}
                      disabled={!editable || approvedLeaveStudentIds.has(student.id)}
                      placeholder="Optional note"
                      onChange={(event) => updateDraft(student.id, { note: event.target.value })}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function AdminStudentAttendance({ profile }: { profile: UserProfile }) {
  const [courses, setCourses] = useState<AttendanceCourse[]>([])
  const [records, setRecords] = useState<StudentAttendanceRecord[]>([])
  const [summaries, setSummaries] = useState<StudentAttendanceSummary[]>([])
  const [attendanceDate, setAttendanceDate] = useState(utcDateAtOffset())
  const [courseFilter, setCourseFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('')
  const [rosterCourseId, setRosterCourseId] = useState('')
  const [rosterStudents, setRosterStudents] = useState<AttendanceStudent[]>([])
  const [rosterDrafts, setRosterDrafts] = useState<Record<string, AttendanceDraft>>({})
  const [approvedLeaveStudentIds, setApprovedLeaveStudentIds] = useState<Set<string>>(new Set())
  const [search, setSearch] = useState('')
  const [drafts, setDrafts] = useState<Record<string, AttendanceDraft>>({})
  const [loading, setLoading] = useState(true)
  const [rosterLoading, setRosterLoading] = useState(true)
  const [savingId, setSavingId] = useState('')
  const [savingRoster, setSavingRoster] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const reload = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [nextCourses, nextRecords, nextSummaries] = await Promise.all([
        loadAttendanceCourses('admin', profile.id),
        loadAdminStudentAttendanceRecords(),
        loadStudentAttendanceSummaries(),
      ])
      setCourses(nextCourses)
      setRecords(nextRecords)
      setSummaries(nextSummaries)
      if (!nextCourses.length) setRosterLoading(false)
      setRosterCourseId((current) =>
        nextCourses.some((course) => course.id === current) ? current : nextCourses[0]?.id ?? '',
      )
      setDrafts(Object.fromEntries(nextRecords.map((record) => [record.id, {
        status: record.status,
        note: record.note ?? '',
      }])))
    } catch (loadError) {
      setError(errorMessage(loadError))
    } finally {
      setLoading(false)
    }
  }, [profile.id])

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const [nextCourses, nextRecords, nextSummaries] = await Promise.all([
          loadAttendanceCourses('admin', profile.id),
          loadAdminStudentAttendanceRecords(),
          loadStudentAttendanceSummaries(),
        ])
        if (!active) return
        setCourses(nextCourses)
        setRecords(nextRecords)
        setSummaries(nextSummaries)
        setRosterCourseId((current) =>
          nextCourses.some((course) => course.id === current) ? current : nextCourses[0]?.id ?? '',
        )
        setDrafts(Object.fromEntries(nextRecords.map((record) => [record.id, {
          status: record.status,
          note: record.note ?? '',
        }])))
        if (!nextCourses.length) setRosterLoading(false)
      } catch (loadError) {
        if (active) setError(errorMessage(loadError))
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => { active = false }
  }, [profile.id])

  useEffect(() => {
    let active = true
    async function loadRoster() {
      if (!rosterCourseId) {
        return
      }
      try {
        const [nextStudents, attendance] = await Promise.all([
          loadApprovedAttendanceStudents(rosterCourseId),
          loadCourseAttendanceForDate(rosterCourseId, attendanceDate),
        ])
        if (!active) return
        const approvedLeaveIds = await loadApprovedStudentLeaveIds(
          rosterCourseId,
          attendanceDate,
          nextStudents.map((student) => student.id),
        )
        if (!active) return
        const approvedLeaveIdSet = new Set(approvedLeaveIds)
        const recordByStudent = new Map(attendance.map((record) => [record.studentId, record]))
        setRosterStudents(nextStudents)
        setApprovedLeaveStudentIds(approvedLeaveIdSet)
        setRosterDrafts(Object.fromEntries(nextStudents.map((student) => {
          const existing = recordByStudent.get(student.id)
          return [student.id, {
            status: existing?.status ?? (approvedLeaveIdSet.has(student.id) ? 'leave' : ''),
            note: existing?.note ?? '',
          }]
        })))
      } catch (loadError) {
        if (active) setError(errorMessage(loadError))
      } finally {
        if (active) setRosterLoading(false)
      }
    }
    void loadRoster()
    return () => { active = false }
  }, [attendanceDate, rosterCourseId])

  const dayRecords = useMemo(() => records.filter((record) =>
    record.attendanceDate === attendanceDate
    && (courseFilter === 'all' || record.courseId === courseFilter)
    && (!statusFilter || record.status === statusFilter)
    && `${record.studentName} ${record.studentUniqueCode ?? ''} ${record.courseTitle}`
      .toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  ), [attendanceDate, courseFilter, records, search, statusFilter])

  const dailyCounts = useMemo(() => {
    const selectedDay = records.filter((record) => record.attendanceDate === attendanceDate)
    return {
      present: selectedDay.filter((record) => record.status === 'present').length,
      absent: selectedDay.filter((record) => record.status === 'absent').length,
      other: selectedDay.filter((record) => record.status === 'late' || record.status === 'excused').length,
      leave: selectedDay.filter((record) => record.status === 'leave').length,
    }
  }, [attendanceDate, records])

  const lowAttendance = useMemo(() => {
    return summaries
      .filter((summary) => summary.courseId !== null
        && summary.attendancePercentage !== null
        && summary.attendancePercentage < 75)
      .sort((left, right) => (left.attendancePercentage ?? 0) - (right.attendancePercentage ?? 0))
  }, [summaries])

  async function saveRecord(record: StudentAttendanceRecord) {
    const draft = drafts[record.id]
    if (!draft?.status) return
    setSavingId(record.id)
    setError('')
    setNotice('')
    try {
      await saveStudentAttendance({
        courseId: record.courseId,
        attendanceDate: record.attendanceDate,
        markedBy: profile.id,
        actorRole: 'admin',
        records: [{
          studentId: record.studentId,
          status: draft.status,
          note: draft.note,
        }],
      })
      setNotice(`Attendance updated for ${record.studentName}.`)
      if (record.courseId === rosterCourseId && record.attendanceDate === attendanceDate) {
        setRosterDrafts((current) => ({
          ...current,
          [record.studentId]: { status: draft.status, note: draft.note },
        }))
      }
      await reload()
    } catch (saveError) {
      setError(errorMessage(saveError))
    } finally {
      setSavingId('')
    }
  }

  async function saveRoster() {
    const values = rosterStudents.flatMap((student) => {
      const draft = rosterDrafts[student.id]
      return draft?.status ? [{
        studentId: student.id,
        status: draft.status,
        note: draft.note,
      }] : []
    })
    if (!values.length) {
      setError('Mark at least one student before saving.')
      return
    }
    setSavingRoster(true)
    setError('')
    setNotice('')
    try {
      await saveStudentAttendance({
        courseId: rosterCourseId,
        attendanceDate,
        markedBy: profile.id,
        actorRole: 'admin',
        records: values,
      })
      setNotice(`Attendance saved for ${values.length} student${values.length === 1 ? '' : 's'}.`)
      setLoading(true)
      await reload()
    } catch (saveError) {
      setError(errorMessage(saveError))
    } finally {
      setSavingRoster(false)
    }
  }

  return (
    <div className="attendance-module">
      <div className="attendance-heading">
        <div>
          <span className="attendance-kicker"><Users size={15} /> Admin monitoring</span>
          <h2>Student attendance</h2>
          <p>Monitor course attendance, identify low-attendance learners, and override any date.</p>
        </div>
      </div>
      <AttendanceNotice error={error} notice={notice} />
      <section className="attendance-metrics">
        <MetricCard icon={CheckCircle2} label="Present on selected date" value={dailyCounts.present} />
        <MetricCard icon={AlertTriangle} label="Absent on selected date" value={dailyCounts.absent} tone="amber" />
        <MetricCard icon={Activity} label="Late or excused" value={dailyCounts.other} tone="blue" />
        <MetricCard icon={CalendarDays} label="Approved leave" value={dailyCounts.leave} />
      </section>
      <section className="attendance-section">
        <div className="attendance-section-heading">
          <div>
            <h3>Mark course roster</h3>
            <p>Record or replace attendance for any date, including classes with no saved marks yet.</p>
          </div>
        </div>
        <div className="attendance-filters attendance-mark-filters">
          <label>
            Course
            <select value={rosterCourseId} onChange={(event) => {
              setRosterLoading(true)
              setError('')
              setRosterCourseId(event.target.value)
            }} disabled={!courses.length}>
              {courses.length === 0 && <option value="">No courses</option>}
              {courses.map((course) => <option key={course.id} value={course.id}>{course.title}</option>)}
            </select>
          </label>
          <div className="attendance-filter-actions">
            <button
              className="small-action"
              type="button"
              disabled={rosterLoading || rosterStudents.length === 0}
              onClick={() => {
                setRosterDrafts(Object.fromEntries(rosterStudents.map((student) => [
                  student.id,
                  {
                    status: approvedLeaveStudentIds.has(student.id) ? 'leave' : 'present',
                    note: rosterDrafts[student.id]?.note ?? '',
                  },
                ])))
                setNotice('')
              }}
            >
              <CheckCircle2 size={15} /> Mark all present
            </button>
            <button className="dashboard-primary-button" type="button" disabled={rosterLoading || savingRoster || !rosterStudents.length} onClick={() => void saveRoster()}>
              <Save size={15} /> {savingRoster ? 'Saving…' : 'Save roster'}
            </button>
          </div>
        </div>
        {rosterLoading ? <LoadingState /> : rosterStudents.length === 0 ? (
          <div className="attendance-empty">No approved students are enrolled in the selected course.</div>
        ) : (
          <div className="attendance-table-wrap">
            <table className="attendance-table">
              <thead><tr><th>Student</th><th>Unique code</th><th>Status</th><th>Note</th></tr></thead>
              <tbody>
                {rosterStudents.map((student) => (
                  <tr key={student.id}>
                    <td><strong>{student.fullName}</strong><small>{student.email}</small></td>
                    <td>{student.uniqueCode ?? '—'}</td>
                    <td>
                      <select
                        aria-label={`Attendance status for ${student.fullName}`}
                        value={rosterDrafts[student.id]?.status ?? ''}
                        disabled={approvedLeaveStudentIds.has(student.id)}
                        onChange={(event) => setRosterDrafts((current) => ({
                          ...current,
                          [student.id]: {
                            status: studentStatusFromSelect(event.target.value),
                            note: current[student.id]?.note ?? '',
                          },
                        }))}
                      >
                        <option value="">Not marked</option>
                        {studentStatuses.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                        {approvedLeaveStudentIds.has(student.id) && <option value="leave">Approved leave</option>}
                      </select>
                    </td>
                    <td>
                      <input
                        aria-label={`Attendance note for ${student.fullName}`}
                        maxLength={500}
                        value={rosterDrafts[student.id]?.note ?? ''}
                        disabled={approvedLeaveStudentIds.has(student.id)}
                        placeholder="Optional note"
                        onChange={(event) => setRosterDrafts((current) => ({
                          ...current,
                          [student.id]: {
                            status: current[student.id]?.status ?? '',
                            note: event.target.value,
                          },
                        }))}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="attendance-section">
        <div className="attendance-section-heading">
          <div>
            <h3>Low attendance alerts</h3>
            <p>Below 75%, based on each student's marked classes in each course.</p>
          </div>
        </div>
        {lowAttendance.length === 0 ? (
          <div className="attendance-empty">No recorded student/course attendance is below 75%.</div>
        ) : (
          <div className="attendance-alert-list">
            {lowAttendance.slice(0, 8).map((item) => (
              <div className="attendance-alert-row" key={`${item.studentId}:${item.courseId}`}>
                <AlertTriangle size={16} />
                <span><strong>{item.studentName}</strong> · {item.studentUniqueCode ?? 'No unique code'} · {item.courseTitle}</span>
                <strong>{formattedPercentage(item.attendancePercentage)}</strong>
              </div>
            ))}
          </div>
        )}
      </section>
      <section className="attendance-section">
        <div className="attendance-section-heading">
          <div>
            <h3>Attendance register</h3>
            <p>Review and override saved marks for any date; use the roster above to create new marks.</p>
          </div>
        </div>
        <div className="attendance-filters">
          <label>
            Date
            <input type="date" value={attendanceDate} onChange={(event) => {
              setRosterLoading(true)
              setError('')
              setAttendanceDate(event.target.value)
            }} />
          </label>
          <label>
            Course
            <select value={courseFilter} onChange={(event) => setCourseFilter(event.target.value)}>
              <option value="all">All courses</option>
              {courses.map((course) => <option key={course.id} value={course.id}>{course.title}</option>)}
            </select>
          </label>
          <label>
            Status
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="">All statuses</option>
              {studentStatuses.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              <option value="leave">Approved leave</option>
            </select>
          </label>
          <label className="attendance-search-label">
            Search student
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name or INX-STU code" />
          </label>
        </div>
        {loading ? <LoadingState /> : dayRecords.length === 0 ? (
          <div className="attendance-empty">No attendance records match this date and filter.</div>
        ) : (
          <div className="attendance-table-wrap">
            <table className="attendance-table">
              <thead><tr><th>Student</th><th>Unique code</th><th>Course</th><th>Status</th><th>Note</th><th>Action</th></tr></thead>
              <tbody>
                {dayRecords.map((record) => (
                  <tr key={record.id}>
                    <td>{record.studentName}</td>
                    <td>{record.studentUniqueCode ?? '—'}</td>
                    <td>{record.courseTitle}</td>
                    <td>
                      <select
                        aria-label={`Attendance status for ${record.studentName}`}
                        value={drafts[record.id]?.status ?? record.status}
                        disabled={record.status === 'leave'}
                        onChange={(event) => setDrafts((current) => ({
                          ...current,
                          [record.id]: {
                            status: studentStatusFromSelect(event.target.value) || record.status,
                            note: current[record.id]?.note ?? record.note ?? '',
                          },
                        }))}
                      >
                        {studentStatuses.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                        {record.status === 'leave' && <option value="leave">Approved leave</option>}
                      </select>
                    </td>
                    <td>
                      <input
                        aria-label={`Attendance note for ${record.studentName}`}
                        maxLength={500}
                        value={drafts[record.id]?.note ?? ''}
                        disabled={record.status === 'leave'}
                        onChange={(event) => setDrafts((current) => ({
                          ...current,
                          [record.id]: {
                            status: current[record.id]?.status ?? record.status,
                            note: event.target.value,
                          },
                        }))}
                      />
                    </td>
                    <td>
                      <button className="small-action" type="button" disabled={savingId === record.id || record.status === 'leave'} onClick={() => void saveRecord(record)}>
                        <Save size={14} /> {savingId === record.id ? 'Saving…' : 'Save'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}

function AdminTeacherAttendance({ profile }: { profile: UserProfile }) {
  return <TeacherAttendancePortalModule profile={profile} role="admin" />
}

function TeacherOwnAttendance({ profile }: { profile: UserProfile }) {
  return <TeacherAttendancePortalModule profile={profile} role="teacher" />
}

function AdminAttendanceSections({ profile }: { profile: UserProfile }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const activeTab = searchParams.get('tab') === 'teacher' ? 'teacher' : 'student'
  return (
    <div className="attendance-module">
      <div className="attendance-heading">
        <div>
          <span className="attendance-kicker"><ClipboardCheck size={15} /> Admin attendance</span>
          <h2>Attendance</h2>
          <p>Review Student records and automated Teacher check-in data.</p>
        </div>
      </div>
      <div className="attendance-section-tabs" role="tablist" aria-label="Attendance sections">
        {(['student', 'teacher'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={activeTab === tab}
            className={activeTab === tab ? 'attendance-section-tab active' : 'attendance-section-tab'}
            onClick={() => setSearchParams({ tab }, { replace: true })}
          >
            {tab === 'student' ? 'Student Attendance' : 'Teacher Attendance'}
          </button>
        ))}
      </div>
      {activeTab === 'student'
        ? <AdminStudentAttendance profile={profile} />
        : <AdminTeacherAttendance profile={profile} />}
    </div>
  )
}

export function AttendanceModule({ profile, role, section }: AttendanceModuleProps) {
  if (role === 'student' && section === 'attendance') {
    return <StudentAttendance profile={profile} />
  }
  if (role === 'teacher' && section === 'attendance') {
    return <TeacherMarkAttendance profile={profile} />
  }
  if (role === 'teacher' && section === 'my-attendance') {
    return <TeacherOwnAttendance profile={profile} />
  }
  if (role === 'admin' && section === 'student-attendance') {
    return <AdminStudentAttendance profile={profile} />
  }
  if (role === 'admin' && section === 'teacher-attendance') {
    return <AdminTeacherAttendance profile={profile} />
  }
  if (role === 'admin' && section === 'attendance') {
    return <AdminAttendanceSections profile={profile} />
  }
  return <div className="attendance-empty">This attendance view is not available for your account.</div>
}
