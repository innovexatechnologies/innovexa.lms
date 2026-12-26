import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  AlertCircle,
  CalendarDays,
  Check,
  Clock3,
  Grid3X3,
  List,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import type { UserProfile } from '../lib/supabase'
import {
  deleteAdminCalendarEvent,
  loadAdminCalendar,
  loadAdminCalendarCourses,
  saveAdminCalendarEvent,
  type AdminCalendarItem,
  type CalendarCourseTimeline,
} from '../services/adminOperationsService'
import {
  CalendarMonthGrid,
  CalendarStatusBadges,
  CourseTimelineCard,
} from './LearningWorkflowModule'

export type AdminOperationsSection = 'calendar'

export function AdminOperationsModule({
  profile,
  section,
}: {
  profile: UserProfile
  section: AdminOperationsSection
}) {
  if (section === 'calendar') return <AdminCalendar profile={profile} />
  return null
}
function formatDate(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}
function localDateTimeValue(date: Date) {
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000)
  return localDate.toISOString().slice(0, 16)
}

function defaultStartTime() {
  return localDateTimeValue(new Date(Date.now() + 60 * 60 * 1000))
}

function AdminCalendar({ profile }: { profile: UserProfile }) {
  const [items, setItems] = useState<AdminCalendarItem[]>([])
  const [courses, setCourses] = useState<CalendarCourseTimeline[]>([])
  const [loading, setLoading] = useState(true)
  const [loadedAt, setLoadedAt] = useState(0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [scope, setScope] = useState<'all' | 'upcoming' | 'past'>('all')
  const [viewMode, setViewMode] = useState<'list' | 'month'>('list')
  const [refreshKey, setRefreshKey] = useState(0)
  const [editingId, setEditingId] = useState('')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [courseId, setCourseId] = useState('')
  const [startsAt, setStartsAt] = useState(defaultStartTime)
  const [endsAt, setEndsAt] = useState('')

  const refresh = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [nextItems, nextCourses] = await Promise.all([
        loadAdminCalendar(),
        loadAdminCalendarCourses(),
      ])
      setItems(nextItems)
      setCourses(nextCourses)
      setLoadedAt(Date.now())
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load the Admin calendar.')
    } finally {
      setLoading(false)
    }
  }, [])

  const requestRefresh = useCallback(() => {
    setRefreshKey((value) => value + 1)
  }, [])

  useEffect(() => {
    void Promise.resolve().then(refresh)
  }, [refresh, refreshKey])

  const visibleItems = useMemo(() => {
    return items.filter((item) => {
      const effectiveEnd = item.ends_at ?? item.starts_at
      if (scope === 'upcoming') return new Date(effectiveEnd).getTime() >= loadedAt
      if (scope === 'past') return new Date(effectiveEnd).getTime() < loadedAt
      return true
    })
  }, [items, loadedAt, scope])

  function resetForm() {
    setEditingId('')
    setTitle('')
    setDescription('')
    setCourseId('')
    setStartsAt(defaultStartTime())
    setEndsAt('')
  }

  function editEvent(item: AdminCalendarItem) {
    if (item.kind !== 'event') return
    setError('')
    setNotice('')
    setEditingId(item.id)
    setTitle(item.title)
    setDescription(item.description)
    setCourseId(item.course_id ?? '')
    setStartsAt(localDateTimeValue(new Date(item.starts_at)))
    setEndsAt(item.ends_at ? localDateTimeValue(new Date(item.ends_at)) : '')
  }

  async function saveEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const startDate = new Date(startsAt)
    const endDate = endsAt ? new Date(endsAt) : null
    if (Number.isNaN(startDate.getTime())) {
      setError('Choose a valid event start date and time.')
      return
    }
    if (endDate && (Number.isNaN(endDate.getTime()) || endDate < startDate)) {
      setError('The event end must be at or after its start.')
      return
    }

    setSaving(true)
    setError('')
    setNotice('')
    try {
      await saveAdminCalendarEvent({
        id: editingId || undefined,
        title,
        description,
        courseId: courseId || null,
        startsAt: startDate.toISOString(),
        endsAt: endDate?.toISOString() ?? null,
        createdBy: profile.id,
      })
      setNotice(editingId ? 'Calendar event updated.' : 'Calendar event created.')
      resetForm()
      await refresh()
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save the calendar event.')
    } finally {
      setSaving(false)
    }
  }

  async function removeEvent(item: AdminCalendarItem) {
    if (item.kind !== 'event') return
    if (!window.confirm(`Delete calendar event “${item.title}”?`)) return
    setError('')
    setNotice('')
    try {
      await deleteAdminCalendarEvent(item.id)
      setNotice('Calendar event deleted.')
      if (editingId === item.id) resetForm()
      await refresh()
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'Could not delete the event.')
    }
  }

  return (
    <div className="admin-operations">
      <div className="admin-operations-heading">
        <div>
          <h2>Institute calendar</h2>
          <p>Manage institute and course events, alongside assessment deadlines.</p>
        </div>
        <div className="calendar-heading-actions">
          <label>
            Show
            <select onChange={(event) => setScope(event.target.value as typeof scope)} value={scope}>
              <option value="all">All dates</option>
              <option value="upcoming">Upcoming</option>
              <option value="past">Past</option>
            </select>
          </label>
          <button className="small-action" onClick={requestRefresh} type="button">
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      {error && <div className="notice notice-error" role="alert"><AlertCircle size={16} /> {error}</div>}
      {notice && <div className="notice notice-success" role="status"><Check size={16} /> {notice}</div>}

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

      {!loading && courses.length > 0 && (
        <div className="calendar-course-timeline-grid">
          {courses.map((course) => (
            <CourseTimelineCard course={course} key={course.id} />
          ))}
        </div>
      )}

      <form className="dashboard-form admin-operation-form" onSubmit={(event) => void saveEvent(event)}>
        <div className="dashboard-form-heading">
          <strong>{editingId ? 'Edit calendar event' : 'Add calendar event'}</strong>
          <span>Assessment deadlines appear automatically and are read-only here.</span>
        </div>
        <label>
          Event title
          <input
            maxLength={180}
            onChange={(event) => setTitle(event.target.value)}
            required
            value={title}
          />
        </label>
        <label>
          Course scope
          <select onChange={(event) => setCourseId(event.target.value)} value={courseId}>
            <option value="">Institute-wide</option>
            {courses.map((course) => (
              <option key={course.id} value={course.id}>{course.title}</option>
            ))}
          </select>
        </label>
        <label>
          Starts at
          <input
            onChange={(event) => setStartsAt(event.target.value)}
            required
            type="datetime-local"
            value={startsAt}
          />
        </label>
        <label>
          Ends at (optional)
          <input
            onChange={(event) => setEndsAt(event.target.value)}
            type="datetime-local"
            value={endsAt}
          />
        </label>
        <label className="dashboard-form-wide">
          Description
          <textarea
            maxLength={5000}
            onChange={(event) => setDescription(event.target.value)}
            rows={3}
            value={description}
          />
        </label>
        <div className="dashboard-form-actions">
          {editingId && (
            <button className="dashboard-secondary-button" onClick={resetForm} type="button">
              Cancel edit
            </button>
          )}
          <button className="dashboard-primary-button" disabled={saving} type="submit">
            <Plus size={15} /> {saving ? 'Saving…' : editingId ? 'Save event' : 'Create event'}
          </button>
        </div>
      </form>

      <div className="admin-operation-list-heading">
        <h3>Events and deadlines</h3>
        <span>{visibleItems.length} shown</span>
      </div>
      {loading ? (
        <div className="table-loading" role="status"><span className="loading-spinner" /> Loading calendar…</div>
      ) : visibleItems.length === 0 ? (
        <div className="empty-state">
          <CalendarDays size={24} />
          <strong>No calendar items</strong>
          <span>Institute events and course assessment deadlines will appear here.</span>
        </div>
      ) : viewMode === 'month' ? (
        <CalendarMonthGrid items={visibleItems} />
      ) : (
        <div className="admin-operation-card-list">
          {visibleItems.map((item) => (
            <article className="admin-operation-card admin-calendar-card" key={`${item.kind}-${item.id}`}>
              <div className="admin-operation-card-main">
                <span className={`admin-operation-tag admin-operation-tag-${item.kind}`}>
                  {item.kind === 'event' ? 'Event' : 'Assessment deadline'}
                </span>
                <h3>{item.title}</h3>
                <p>{item.description || 'No additional details.'}</p>
                <div className="admin-operation-meta">
                  <span>{item.course_title ?? (item.course_id ? 'Course' : 'Institute-wide')}</span>
                  <time><Clock3 size={14} /> {formatDate(item.starts_at)}</time>
                  {item.status && <span className={`status-pill status-${item.status}`}>{item.status}</span>}
                </div>
                <CalendarStatusBadges item={item} />
              </div>
              {item.kind === 'event' && (
                <div className="admin-operation-actions">
                  <button className="small-action" onClick={() => editEvent(item)} type="button">
                    <Pencil size={14} /> Edit
                  </button>
                  <button className="small-action small-action-reject" onClick={() => void removeEvent(item)} type="button">
                    <Trash2 size={14} /> Delete
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  )
}
