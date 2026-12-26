import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  ArrowRight,
  Bell,
  CalendarDays,
  Check,
  Clock3,
  GraduationCap,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import type { UserProfile } from '../lib/supabase'
import {
  loadLearningCalendar,
  loadLearningNotifications,
  loadStudentCourseProgress,
  loadTeacherStudentProgress,
  markLearningNotificationRead,
  type LearningCalendarItem,
  type LearningCourseProgress,
  type LearningNotification,
  type TeacherStudentProgress,
  type TeacherProgressCourse,
} from '../services/learningWorkflowService'

export type LearningWorkflowSection =
  | 'calendar'
  | 'notifications'
  | 'course-progress'
  | 'student-progress'

export function LearningWorkflowModule({
  profile,
  section,
  onNotificationsChanged,
}: {
  profile: UserProfile
  section: LearningWorkflowSection
  onNotificationsChanged?: () => void
}) {
  if (section === 'calendar') return <LearningCalendar />
  if (section === 'notifications') {
    return (
      <LearningNotifications
        onChanged={onNotificationsChanged}
        profileId={profile.id}
      />
    )
  }
  if (section === 'course-progress') {
    return <StudentCourseProgress studentId={profile.id} />
  }
  return <TeacherProgressAnalytics teacherId={profile.id} />
}

function formatDate(value: string | null) {
  if (!value) return 'No deadline'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

function LearningNotifications({
  profileId,
  onChanged,
}: {
  profileId: string
  onChanged?: () => void
}) {
  const [items, setItems] = useState<LearningNotification[]>([])
  const [loading, setLoading] = useState(true)
  const [savingId, setSavingId] = useState('')
  const [error, setError] = useState('')
  const [filter, setFilter] = useState<'all' | 'unread' | 'read'>('all')
  const [refreshKey, setRefreshKey] = useState(0)

  const refresh = useCallback(() => setRefreshKey((value) => value + 1), [])

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setError('')
      try {
        const next = await loadLearningNotifications(profileId)
        if (active) setItems(next)
      } catch (loadError) {
        if (active) {
          setError(loadError instanceof Error ? loadError.message : 'Could not load notifications.')
        }
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [profileId, refreshKey])

  const visibleItems = useMemo(
    () => items.filter((item) =>
      filter === 'all'
      || (filter === 'unread' && !item.read_at)
      || (filter === 'read' && Boolean(item.read_at)),
    ),
    [filter, items],
  )

  async function markRead(item: LearningNotification) {
    setSavingId(item.id)
    setError('')
    try {
      await markLearningNotificationRead(item.id)
      refresh()
      onChanged?.()
    } catch (markError) {
      setError(markError instanceof Error ? markError.message : 'Could not mark notification as read.')
    } finally {
      setSavingId('')
    }
  }

  return (
    <section className="learning-workflow">
      <div className="learning-section-heading">
        <div>
          <h2>Notifications</h2>
          <p>Read account notices and follow any related portal links.</p>
        </div>
        <span className="learning-summary-badge">
          <Bell size={15} /> {items.filter((item) => !item.read_at).length} unread
        </span>
      </div>
      <div className="learning-filter-row" role="group" aria-label="Filter notifications">
        {(['all', 'unread', 'read'] as const).map((value) => (
          <button
            aria-pressed={filter === value}
            className={filter === value ? 'learning-filter-active' : ''}
            key={value}
            onClick={() => setFilter(value)}
            type="button"
          >
            {value[0].toUpperCase() + value.slice(1)}
          </button>
        ))}
      </div>
      {error && <div className="notice notice-error" role="alert"><AlertCircle size={16} /> {error}</div>}
      {loading ? (
        <div className="table-loading" role="status"><span className="loading-spinner" /> Loading notifications…</div>
      ) : visibleItems.length === 0 ? (
        <div className="empty-state">
          <Bell size={24} />
          <strong>No notifications in this view</strong>
          <span>New account notifications will appear here.</span>
        </div>
      ) : (
        <div className="learning-notification-list">
          {visibleItems.map((item) => (
            <article className={`learning-notification-card ${item.read_at ? 'is-read' : 'is-unread'}`} key={item.id}>
              <div className="learning-notification-copy">
                <div className="learning-notification-title">
                  <h3>{item.title}</h3>
                  <span className={`status-pill ${item.read_at ? 'status-approved' : 'status-pending'}`}>
                    {item.read_at ? 'Read' : 'Unread'}
                  </span>
                </div>
                <p>{item.body}</p>
                <time>{formatDate(item.created_at)}</time>
                {item.link_path && (
                  <Link className="dashboard-text-link" to={item.link_path}>
                    Open related page <ArrowRight size={14} />
                  </Link>
                )}
              </div>
              {!item.read_at && (
                <button
                  className="small-action small-action-approve"
                  disabled={savingId === item.id}
                  onClick={() => void markRead(item)}
                  type="button"
                >
                  <Check size={14} /> {savingId === item.id ? 'Saving…' : 'Mark read'}
                </button>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  )
}

function LearningCalendar() {
  const [items, setItems] = useState<LearningCalendarItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [scope, setScope] = useState<'all' | 'upcoming' | 'past'>('upcoming')
  const [loadedAt, setLoadedAt] = useState(0)

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setError('')
      try {
        const next = await loadLearningCalendar()
        if (active) {
          setItems(next)
          setLoadedAt(Date.now())
        }
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load the calendar.')
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [])

  const visibleItems = useMemo(() => {
    return items.filter((item) => {
      const effectiveEnd = item.ends_at ?? item.starts_at
      const isPast = loadedAt > 0 && new Date(effectiveEnd).getTime() < loadedAt
      return scope === 'all'
        || (scope === 'past' && isPast)
        || (scope === 'upcoming' && !isPast)
    })
  }, [items, loadedAt, scope])

  return (
    <section className="learning-workflow">
      <div className="learning-section-heading">
        <div>
          <h2>Calendar and deadlines</h2>
          <p>Institute events and published course assessment deadlines visible to your account.</p>
        </div>
        <span className="learning-summary-badge"><CalendarDays size={15} /> {visibleItems.length} items</span>
      </div>
      <div className="learning-filter-row" role="group" aria-label="Filter calendar">
        {(['upcoming', 'past', 'all'] as const).map((value) => (
          <button
            aria-pressed={scope === value}
            className={scope === value ? 'learning-filter-active' : ''}
            key={value}
            onClick={() => setScope(value)}
            type="button"
          >
            {value[0].toUpperCase() + value.slice(1)}
          </button>
        ))}
      </div>
      {error && <div className="notice notice-error" role="alert"><AlertCircle size={16} /> {error}</div>}
      {loading ? (
        <div className="table-loading" role="status"><span className="loading-spinner" /> Loading calendar…</div>
      ) : visibleItems.length === 0 ? (
        <div className="empty-state">
          <CalendarDays size={24} />
          <strong>No calendar items</strong>
          <span>New events and deadlines for your enrolled or assigned courses will appear here.</span>
        </div>
      ) : (
        <div className="learning-calendar-list">
          {visibleItems.map((item) => (
            <article className="learning-calendar-card" key={`${item.kind}-${item.id}`}>
              <div className={`learning-calendar-icon ${item.kind}`}>
                {item.kind === 'deadline' ? <Clock3 size={19} /> : <CalendarDays size={19} />}
              </div>
              <div className="learning-calendar-copy">
                <div className="learning-calendar-title">
                  <h3>{item.title}</h3>
                  <span className={`status-pill ${item.kind === 'deadline' ? 'status-pending' : 'status-approved'}`}>
                    {item.kind === 'deadline' ? 'Deadline' : 'Event'}
                  </span>
                </div>
                <span>{item.course_title ?? 'Institute-wide'}</span>
                {item.description && <p>{item.description}</p>}
              </div>
              <time>{formatDate(item.starts_at)}</time>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}

function StudentCourseProgress({ studentId }: { studentId: string }) {
  const [courses, setCourses] = useState<LearningCourseProgress[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setError('')
      try {
        const next = await loadStudentCourseProgress(studentId)
        if (active) setCourses(next)
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load course progress.')
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [studentId])

  return (
    <section className="learning-workflow">
      <div className="learning-section-heading">
        <div>
          <h2>Course progress</h2>
          <p>Completion counts include published lessons completed and published assessments submitted.</p>
        </div>
      </div>
      {error && <div className="notice notice-error" role="alert"><AlertCircle size={16} /> {error}</div>}
      {loading ? (
        <div className="table-loading" role="status"><span className="loading-spinner" /> Calculating progress…</div>
      ) : !courses.length ? (
        <div className="empty-state">
          <GraduationCap size={24} />
          <strong>No enrolled courses</strong>
          <span>Approved enrollments will show course progress here.</span>
        </div>
      ) : (
        <div className="learning-progress-grid">
          {courses.map((course) => (
            <ProgressCard course={course} key={course.course_id} />
          ))}
        </div>
      )}
    </section>
  )
}

function ProgressCard({ course }: { course: LearningCourseProgress }) {
  return (
    <article className="learning-progress-card">
      <div className="learning-progress-heading">
        <div>
          <span className="learning-course-category">{course.category}</span>
          <h3>{course.course_title}</h3>
        </div>
        <strong>{course.percentage}%</strong>
      </div>
      <div
        aria-label={`${course.course_title}: ${course.percentage}% complete`}
        aria-valuemax={100}
        aria-valuemin={0}
        aria-valuenow={course.percentage}
        className="learning-progress-track"
        role="progressbar"
      >
        <span style={{ width: `${course.percentage}%` }} />
      </div>
      <div className="learning-progress-breakdown">
        <span>Lessons <strong>{course.lessons_completed}/{course.lessons_total}</strong></span>
        <span>Assessments submitted <strong>{course.assessments_submitted}/{course.assessments_total}</strong></span>
      </div>
      <span className={`status-pill ${course.is_complete ? 'status-approved' : 'status-pending'}`}>
        {course.is_complete ? 'Course learning complete' : 'In progress'}
      </span>
      <small>Only published learning items are included in this percentage.</small>
    </article>
  )
}

function TeacherProgressAnalytics({ teacherId }: { teacherId: string }) {
  const [records, setRecords] = useState<TeacherStudentProgress[]>([])
  const [courses, setCourses] = useState<TeacherProgressCourse[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [courseId, setCourseId] = useState('')

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setError('')
      try {
        const next = await loadTeacherStudentProgress(teacherId)
        if (!active) return
        setRecords(next.students)
        setCourses(next.courses)
        const available = next.courses.map((course) => course.id)
        setCourseId((current) => current && available.includes(current)
          ? current
          : available[0] ?? '')
      } catch (loadError) {
        if (active) {
          setError(loadError instanceof Error ? loadError.message : 'Could not load student analytics.')
        }
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [teacherId])

  const courseOptions = courses
  const filtered = records.filter((record) => record.course_id === courseId)
  const pendingReviewCount = filtered.reduce((sum, record) => sum + record.awaiting_review, 0)
  const averageProgress = filtered.length
    ? Math.round(filtered.reduce((sum, record) => sum + record.percentage, 0) / filtered.length)
    : 0

  return (
    <section className="learning-workflow">
      <div className="learning-section-heading">
        <div>
          <h2>Student progress and grading</h2>
          <p>Progress and assessment records are limited to students enrolled in your assigned courses.</p>
        </div>
      </div>
      {error && <div className="notice notice-error" role="alert"><AlertCircle size={16} /> {error}</div>}
      {loading ? (
        <div className="table-loading" role="status"><span className="loading-spinner" /> Loading analytics…</div>
      ) : !courseOptions.length ? (
        <div className="empty-state">
          <GraduationCap size={24} />
          <strong>No assigned courses</strong>
          <span>An administrator must assign a course before student analytics are available.</span>
        </div>
      ) : (
        <>
          <div className="learning-filter-row">
            <label>
              Assigned course
              <select onChange={(event) => setCourseId(event.target.value)} value={courseId}>
                {courseOptions.map((course) => (
                  <option key={course.id} value={course.id}>{course.title}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="learning-analytics-summary">
            <article><span>Students</span><strong>{filtered.length}</strong></article>
            <article><span>Average completion</span><strong>{averageProgress}%</strong></article>
            <article><span>Submissions awaiting review</span><strong>{pendingReviewCount}</strong></article>
          </div>
          <div className="learning-analytics-table-wrap">
            <table className="learning-analytics-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Progress</th>
                  <th>Lessons</th>
                  <th>Assessments</th>
                  <th>Awaiting review</th>
                  <th>Graded average</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((record) => (
                  <tr key={`${record.course_id}:${record.student_id}`}>
                    <td>
                      <strong>{record.student_name}</strong>
                      <small>{record.student_unique_code ?? record.student_email}</small>
                    </td>
                    <td>{record.percentage}%</td>
                    <td>{record.lessons_completed}/{record.lessons_total}</td>
                    <td>{record.assessments_submitted}/{record.assessments_total}</td>
                    <td>{record.awaiting_review}</td>
                    <td>{record.average_percentage === null ? '—' : `${record.average_percentage}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {filtered.length === 0 && (
            <div className="empty-state">
              <GraduationCap size={24} />
              <strong>No approved students in this course</strong>
              <span>Only students with approved course enrollment are included.</span>
            </div>
          )}
        </>
      )}
    </section>
  )
}
