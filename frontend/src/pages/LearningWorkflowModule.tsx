import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  ArrowRight,
  Bell,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  GraduationCap,
  Grid3X3,
  List,
  RefreshCw,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import type { UserProfile } from '../lib/supabase'
import {
  loadLearningCalendar,
  loadLearningNotifications,
  loadStudentCourseProgress,
  loadTeacherStudentProgress,
  markLearningNotificationRead,
  type CalendarCourseTimeline,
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
  if (section === 'calendar') {
    return (
      <LearningCalendar
        role={profile.role === 'teacher' ? 'teacher' : 'student'}
        userId={profile.id}
      />
    )
  }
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

export interface CalendarGridItem {
  id: string
  kind: 'event' | 'deadline'
  title: string
  description: string
  course_id: string | null
  course_title: string | null
  starts_at: string
  ends_at: string | null
  status: string | null
  assessment_type: 'assignment' | 'project' | 'quiz' | 'test' | null
  completion_status: 'submitted' | 'graded' | 'pending' | 'overdue' | null
  graded_count: number
  pending_count: number
  submitted_count: number
}

function dateOnly(value: string): Date {
  return new Date(`${value.slice(0, 10)}T00:00:00`)
}

function dayKey(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function overlapsDay(item: CalendarGridItem, day: Date): boolean {
  const start = dateOnly(item.starts_at)
  const end = dateOnly(item.ends_at ?? item.starts_at)
  const dayStart = new Date(day.getFullYear(), day.getMonth(), day.getDate())
  const dayEnd = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 23, 59, 59)
  return start <= dayEnd && end >= dayStart
}

export function CourseTimelineCard({ course }: { course: CalendarCourseTimeline }) {
  if (!course.startDate || !course.endDate) return null
  const start = dateOnly(course.startDate)
  const end = dateOnly(course.endDate)
  const now = new Date()
  const totalDays = Math.max(1, Math.round((end.getTime() - start.getTime()) / 86400000) + 1)
  const elapsedDays = Math.max(
    0,
    Math.min(totalDays, Math.round((now.getTime() - start.getTime()) / 86400000) + 1),
  )
  const status = now < start
    ? 'Upcoming'
    : now > end
      ? 'Completed'
      : 'In Progress'
  const progress = status === 'Upcoming'
    ? 0
    : status === 'Completed'
      ? 100
      : Math.round((elapsedDays / totalDays) * 100)

  return (
    <article className="calendar-course-timeline">
      <div>
        <span className={`status-pill status-${status === 'In Progress' ? 'published' : status === 'Completed' ? 'approved' : 'draft'}`}>
          {status}
        </span>
        <strong>{course.title}</strong>
      </div>
      <div className="calendar-course-dates">
        <span>Start {formatDate(course.startDate)}</span>
        <span>End {formatDate(course.endDate)}</span>
      </div>
      <div className="calendar-course-progress">
        <span>{status === 'In Progress' ? `Day ${elapsedDays} of ${totalDays}` : `${progress}% elapsed`}</span>
        <div aria-label={`${progress}% course timeline elapsed`}>
          <i style={{ width: `${progress}%` }} />
        </div>
      </div>
    </article>
  )
}

export function CalendarStatusBadges({ item }: { item: CalendarGridItem }) {
  if (item.kind !== 'deadline') return null
  const assessmentLabel = item.assessment_type
    ? item.assessment_type[0].toUpperCase() + item.assessment_type.slice(1)
    : 'Assessment'
  return (
    <div className="calendar-item-badges">
      <span className="calendar-assessment-type">{assessmentLabel}</span>
      {item.status && (
        <span className={`status-pill status-${item.status}`}>{item.status}</span>
      )}
      {item.completion_status && (
        <span className={`status-pill status-${item.completion_status}`}>
          {item.completion_status[0].toUpperCase() + item.completion_status.slice(1)}
        </span>
      )}
      {(item.graded_count > 0 || item.pending_count > 0) && (
        <span className="calendar-readiness">
          {item.graded_count} graded · {item.pending_count} pending
        </span>
      )}
    </div>
  )
}

export function CalendarMonthGrid({ items }: { items: CalendarGridItem[] }) {
  const [month, setMonth] = useState(() => {
    const today = new Date()
    return new Date(today.getFullYear(), today.getMonth(), 1)
  })
  const [selectedDay, setSelectedDay] = useState<string | null>(null)
  const monthStart = new Date(month.getFullYear(), month.getMonth(), 1)
  const gridStart = new Date(
    monthStart.getFullYear(),
    monthStart.getMonth(),
    1 - monthStart.getDay(),
  )
  const days = Array.from({ length: 42 }, (_, index) => {
    const day = new Date(gridStart)
    day.setDate(gridStart.getDate() + index)
    return day
  })
  const selectedItems = selectedDay
    ? items.filter((item) => overlapsDay(item, dateOnly(selectedDay)))
    : []

  function changeMonth(offset: number) {
    setMonth((current) => new Date(current.getFullYear(), current.getMonth() + offset, 1))
    setSelectedDay(null)
  }

  return (
    <div className="calendar-month-view">
      <div className="calendar-month-heading">
        <button aria-label="Previous month" onClick={() => changeMonth(-1)} type="button">
          <ChevronLeft size={17} />
        </button>
        <strong>
          {new Intl.DateTimeFormat(undefined, {
            month: 'long',
            year: 'numeric',
          }).format(month)}
        </strong>
        <button aria-label="Next month" onClick={() => changeMonth(1)} type="button">
          <ChevronRight size={17} />
        </button>
      </div>
      <div className="calendar-month-weekdays">
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
          <span key={day}>{day}</span>
        ))}
      </div>
      <div className="calendar-month-grid">
        {days.map((day) => {
          const key = dayKey(day)
          const dayItems = items.filter((item) => overlapsDay(item, day))
          const isOutside = day.getMonth() !== month.getMonth()
          return (
            <button
              aria-label={`${formatDate(key)}: ${dayItems.length} items`}
              className={`${isOutside ? 'is-outside' : ''}${selectedDay === key ? ' is-selected' : ''}`}
              key={key}
              onClick={() => setSelectedDay(key)}
              type="button"
            >
              <span>{day.getDate()}</span>
              {dayItems.slice(0, 2).map((item) => (
                <i className={item.kind} key={item.id}>{item.title}</i>
              ))}
              {dayItems.length > 2 && <small>+{dayItems.length - 2} more</small>}
            </button>
          )
        })}
      </div>
      <div className="calendar-day-inspector">
        <strong>{selectedDay ? formatDate(selectedDay) : 'Select a day to inspect its schedule'}</strong>
        {selectedDay && selectedItems.length === 0 && <span>No items on this date.</span>}
        {selectedItems.map((item) => (
          <div key={item.id}>
            <span>{item.kind === 'deadline' ? 'Deadline' : 'Event'}</span>
            <strong>{item.title}</strong>
            <small>{item.course_title ?? 'Institute-wide'}</small>
            <CalendarStatusBadges item={item} />
          </div>
        ))}
      </div>
    </div>
  )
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

function LearningCalendar({
  role,
  userId,
}: {
  role: 'teacher' | 'student'
  userId: string
}) {
  const [items, setItems] = useState<LearningCalendarItem[]>([])
  const [courses, setCourses] = useState<CalendarCourseTimeline[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [scope, setScope] = useState<'all' | 'upcoming' | 'past'>('upcoming')
  const [loadedAt, setLoadedAt] = useState(0)
  const [viewMode, setViewMode] = useState<'list' | 'month'>('list')
  const [refreshKey, setRefreshKey] = useState(0)

  const refresh = useCallback(() => setRefreshKey((value) => value + 1), [])

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setError('')
      try {
        const next = await loadLearningCalendar(role, userId)
        if (active) {
          setItems(next.items)
          setCourses(next.courses)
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
  }, [refreshKey, role, userId])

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
        <div className="calendar-heading-actions">
          <span className="learning-summary-badge"><CalendarDays size={15} /> {visibleItems.length} items</span>
          <button className="small-action" onClick={refresh} type="button">
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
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
      <div className="calendar-view-toggle" role="group" aria-label="Calendar view">
        <button
          aria-pressed={viewMode === 'list'}
          className={viewMode === 'list' ? 'selected' : ''}
          onClick={() => setViewMode('list')}
          type="button"
        >
          <List size={14} /> List
        </button>
        <button
          aria-pressed={viewMode === 'month'}
          className={viewMode === 'month' ? 'selected' : ''}
          onClick={() => setViewMode('month')}
          type="button"
        >
          <Grid3X3 size={14} /> Monthly grid
        </button>
      </div>
      {error && <div className="notice notice-error" role="alert"><AlertCircle size={16} /> {error}</div>}
      {loading ? (
        <div className="table-loading" role="status"><span className="loading-spinner" /> Loading calendar…</div>
      ) : courses.length > 0 ? (
        <div className="calendar-course-timeline-grid">
          {courses.map((course) => (
            <CourseTimelineCard course={course} key={course.id} />
          ))}
        </div>
      ) : null}
      {loading ? null : visibleItems.length === 0 ? (
        <div className="empty-state">
          <CalendarDays size={24} />
          <strong>No calendar items</strong>
          <span>New events and deadlines for your enrolled or assigned courses will appear here.</span>
        </div>
      ) : viewMode === 'month' ? (
        <CalendarMonthGrid items={visibleItems} />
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
                <CalendarStatusBadges item={item} />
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
