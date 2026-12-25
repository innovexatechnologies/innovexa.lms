import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  AlertCircle,
  Bell,
  CalendarDays,
  Check,
  Clock3,
  FileText,
  Pencil,
  Plus,
  Send,
  Settings,
  Trash2,
} from 'lucide-react'
import type { UserProfile } from '../lib/supabase'
import {
  deleteAdminCalendarEvent,
  deleteAdminNotification,
  deleteInstituteSetting,
  loadAdminCalendar,
  loadAdminCalendarCourses,
  loadAdminNotifications,
  loadInstituteSettings,
  saveAdminCalendarEvent,
  saveInstituteSetting,
  sendAdminNotification,
  type AdminCalendarItem,
  type AdminNotification,
  type InstituteSetting,
} from '../services/adminOperationsService'

export type AdminOperationsSection = 'calendar' | 'notifications' | 'settings'

export function AdminOperationsModule({
  profile,
  section,
  onNotificationsChanged,
}: {
  profile: UserProfile
  section: AdminOperationsSection
  onNotificationsChanged: () => void
}) {
  if (section === 'calendar') return <AdminCalendar profile={profile} />
  if (section === 'notifications') {
    return <AdminNotifications onChanged={onNotificationsChanged} />
  }
  return <InstituteSettingsPanel profile={profile} />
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
  const [courses, setCourses] = useState<Array<{ id: string; title: string }>>([])
  const [loading, setLoading] = useState(true)
  const [loadedAt, setLoadedAt] = useState(0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [scope, setScope] = useState<'all' | 'upcoming' | 'past'>('all')
  const [editingId, setEditingId] = useState('')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [courseId, setCourseId] = useState('')
  const [startsAt, setStartsAt] = useState(defaultStartTime)
  const [endsAt, setEndsAt] = useState('')

  async function refresh() {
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
  }

  useEffect(() => {
    void Promise.resolve().then(refresh)
  }, [])

  const visibleItems = useMemo(() => {
    return items.filter((item) => {
      if (scope === 'upcoming') return new Date(item.starts_at).getTime() >= loadedAt
      if (scope === 'past') return new Date(item.starts_at).getTime() < loadedAt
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
        <label>
          Show
          <select onChange={(event) => setScope(event.target.value as typeof scope)} value={scope}>
            <option value="all">All dates</option>
            <option value="upcoming">Upcoming</option>
            <option value="past">Past</option>
          </select>
        </label>
      </div>

      {error && <div className="notice notice-error" role="alert"><AlertCircle size={16} /> {error}</div>}
      {notice && <div className="notice notice-success" role="status"><Check size={16} /> {notice}</div>}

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

function InstituteSettingsPanel({ profile }: { profile: UserProfile }) {
  const [settings, setSettings] = useState<InstituteSetting[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [editingKey, setEditingKey] = useState('')
  const [key, setKey] = useState('')
  const [jsonValue, setJsonValue] = useState('""')

  async function refresh() {
    setLoading(true)
    setError('')
    try {
      setSettings(await loadInstituteSettings())
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load institute settings.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void Promise.resolve().then(refresh)
  }, [])

  function beginEdit(setting?: InstituteSetting) {
    setError('')
    setNotice('')
    setFormOpen(true)
    setEditingKey(setting?.key ?? '')
    setKey(setting?.key ?? '')
    setJsonValue(JSON.stringify(setting ? setting.value : '', null, 2))
  }

  function cancelEdit() {
    setFormOpen(false)
    setEditingKey('')
    setKey('')
    setJsonValue('""')
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const normalizedKey = key.trim()
    if (!normalizedKey || normalizedKey.length > 120) {
      setError('Setting keys must contain between 1 and 120 characters.')
      return
    }

    let parsedValue: unknown
    try {
      parsedValue = JSON.parse(jsonValue)
    } catch {
      setError('Enter a valid JSON value (for example a string, number, object, or array).')
      return
    }

    setSaving(true)
    setError('')
    setNotice('')
    try {
      await saveInstituteSetting(normalizedKey, parsedValue, profile.id)
      setNotice(editingKey ? 'Institute setting updated.' : 'Institute setting created.')
      cancelEdit()
      await refresh()
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save this setting.')
    } finally {
      setSaving(false)
    }
  }

  async function remove(setting: InstituteSetting) {
    if (!window.confirm(`Delete setting “${setting.key}”?`)) return
    setError('')
    setNotice('')
    try {
      await deleteInstituteSetting(setting.key)
      setNotice('Institute setting deleted.')
      if (editingKey === setting.key) {
        cancelEdit()
      }
      await refresh()
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'Could not delete this setting.')
    }
  }

  return (
    <div className="admin-operations">
      <div className="admin-operations-heading">
        <div>
          <h2>Institute settings</h2>
          <p>Create and maintain institute configuration as JSON values.</p>
        </div>
        <button className="dashboard-primary-button" onClick={() => beginEdit()} type="button">
          <Plus size={15} /> New setting
        </button>
      </div>
      {error && <div className="notice notice-error" role="alert"><AlertCircle size={16} /> {error}</div>}
      {notice && <div className="notice notice-success" role="status"><Check size={16} /> {notice}</div>}

      {formOpen && (
        <form className="dashboard-form admin-operation-form" onSubmit={(event) => void save(event)}>
          <div className="dashboard-form-heading">
            <strong>{editingKey ? `Edit ${editingKey}` : 'Add institute setting'}</strong>
            <span>Values are stored as PostgreSQL JSONB and must be valid JSON.</span>
          </div>
          <label>
            Setting key
            <input
              disabled={Boolean(editingKey)}
              maxLength={120}
              onChange={(event) => setKey(event.target.value)}
              required
              value={key}
            />
          </label>
          <label className="dashboard-form-wide">
            JSON value
            <textarea
              className="admin-setting-json"
              onChange={(event) => setJsonValue(event.target.value)}
              required
              rows={5}
              value={jsonValue}
            />
          </label>
          <div className="dashboard-form-actions">
            <button className="dashboard-secondary-button" onClick={cancelEdit} type="button">
              Cancel
            </button>
            <button className="dashboard-primary-button" disabled={saving} type="submit">
              <Check size={15} /> {saving ? 'Saving…' : 'Save setting'}
            </button>
          </div>
        </form>
      )}

      <div className="admin-operation-list-heading">
        <h3>Configured values</h3>
        <span>{settings.length} settings</span>
      </div>
      {loading ? (
        <div className="table-loading" role="status"><span className="loading-spinner" /> Loading settings…</div>
      ) : settings.length === 0 ? (
        <div className="empty-state">
          <Settings size={24} />
          <strong>No institute settings yet</strong>
          <span>Add configuration values to manage institute preferences.</span>
        </div>
      ) : (
        <div className="admin-operation-card-list">
          {settings.map((setting) => (
            <article className="admin-operation-card admin-setting-card" key={setting.key}>
              <div className="admin-operation-card-main">
                <h3>{setting.key}</h3>
                <pre>{JSON.stringify(setting.value, null, 2)}</pre>
                <time>Updated {formatDate(setting.updated_at)}</time>
              </div>
              <div className="admin-operation-actions">
                <button className="small-action" onClick={() => beginEdit(setting)} type="button">
                  <Pencil size={14} /> Edit
                </button>
                <button className="small-action small-action-reject" onClick={() => void remove(setting)} type="button">
                  <Trash2 size={14} /> Delete
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}

function AdminNotifications({ onChanged }: { onChanged: () => void }) {
  const [notifications, setNotifications] = useState<AdminNotification[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [filter, setFilter] = useState<'all' | 'unread' | 'read'>('all')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [audience, setAudience] = useState<'student' | 'teacher' | 'all'>('all')
  const [linkPath, setLinkPath] = useState('')

  async function refresh() {
    setLoading(true)
    setError('')
    try {
      setNotifications(await loadAdminNotifications())
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load notifications.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void Promise.resolve().then(refresh)
  }, [])

  const visibleNotifications = useMemo(
    () => notifications.filter((notification) =>
      filter === 'all'
        || (filter === 'unread' && !notification.read_at)
        || (filter === 'read' && Boolean(notification.read_at)),
    ),
    [filter, notifications],
  )

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const recipientCount = await sendAdminNotification({
        title,
        body,
        audience,
        linkPath: linkPath.trim() || null,
      })
      setNotice(`Notification sent to ${recipientCount} approved account(s).`)
      setTitle('')
      setBody('')
      setLinkPath('')
      await refresh()
      onChanged()
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : 'Could not send notifications.')
    } finally {
      setSaving(false)
    }
  }

  async function remove(notification: AdminNotification) {
    if (!window.confirm(`Remove the notification for ${notification.recipient_name}?`)) return
    setError('')
    setNotice('')
    try {
      await deleteAdminNotification(notification.id)
      setNotice('Notification removed.')
      await refresh()
      onChanged()
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'Could not remove this notification.')
    }
  }

  const unreadCount = notifications.filter((notification) => !notification.read_at).length
  return (
    <div className="admin-operations">
      <div className="admin-operations-heading">
        <div>
          <h2>Notifications</h2>
          <p>Send notices to approved accounts and monitor their read status.</p>
        </div>
        <span className="admin-operation-summary">
          <Bell size={15} /> {unreadCount} unread of {notifications.length}
        </span>
      </div>
      {error && <div className="notice notice-error" role="alert"><AlertCircle size={16} /> {error}</div>}
      {notice && <div className="notice notice-success" role="status"><Check size={16} /> {notice}</div>}

      <form className="dashboard-form admin-operation-form" onSubmit={(event) => void send(event)}>
        <div className="dashboard-form-heading">
          <strong>Send notification</strong>
          <span>Only approved Students and Teachers receive notifications.</span>
        </div>
        <label>
          Audience
          <select onChange={(event) => setAudience(event.target.value as typeof audience)} value={audience}>
            <option value="all">All approved Students and Teachers</option>
            <option value="student">Approved Students</option>
            <option value="teacher">Approved Teachers</option>
          </select>
        </label>
        <label>
          In-app link (optional)
          <input
            maxLength={500}
            onChange={(event) => setLinkPath(event.target.value)}
            placeholder="/dashboard/student/announcements"
            value={linkPath}
          />
        </label>
        <label className="dashboard-form-wide">
          Title
          <input
            maxLength={180}
            onChange={(event) => setTitle(event.target.value)}
            required
            value={title}
          />
        </label>
        <label className="dashboard-form-wide">
          Message
          <textarea
            maxLength={20000}
            onChange={(event) => setBody(event.target.value)}
            required
            rows={4}
            value={body}
          />
        </label>
        <div className="dashboard-form-actions">
          <button className="dashboard-primary-button" disabled={saving} type="submit">
            <Send size={15} /> {saving ? 'Sending…' : 'Send notification'}
          </button>
        </div>
      </form>

      <div className="admin-operation-list-heading">
        <h3>Delivery and read status</h3>
        <label>
          <span>Filter</span>
          <select onChange={(event) => setFilter(event.target.value as typeof filter)} value={filter}>
            <option value="all">All</option>
            <option value="unread">Unread</option>
            <option value="read">Read</option>
          </select>
        </label>
      </div>
      {loading ? (
        <div className="table-loading" role="status"><span className="loading-spinner" /> Loading notifications…</div>
      ) : visibleNotifications.length === 0 ? (
        <div className="empty-state">
          <FileText size={24} />
          <strong>No notifications in this view</strong>
          <span>Sent notifications and their recipient read states will appear here.</span>
        </div>
      ) : (
        <div className="admin-operation-card-list">
          {visibleNotifications.map((notification) => (
            <article className="admin-operation-card admin-notification-card" key={notification.id}>
              <div className="admin-operation-card-main">
                <div className="admin-notification-recipient">
                  <strong>{notification.recipient_name}</strong>
                  {notification.recipient_unique_code && (
                    <span>{notification.recipient_unique_code}</span>
                  )}
                  <span className={`status-pill status-${notification.recipient_role}`}>
                    {notification.recipient_role}
                  </span>
                </div>
                <h3>{notification.title}</h3>
                <p>{notification.body}</p>
                <div className="admin-operation-meta">
                  <span>{notification.recipient_email}</span>
                  <time>{formatDate(notification.created_at)}</time>
                  <span className={`status-pill ${notification.read_at ? 'status-approved' : 'status-pending'}`}>
                    {notification.read_at ? `Read ${formatDate(notification.read_at)}` : 'Unread'}
                  </span>
                  {notification.link_path && <span>{notification.link_path}</span>}
                </div>
              </div>
              <button
                aria-label={`Delete notification for ${notification.recipient_name}`}
                className="small-action small-action-reject"
                onClick={() => void remove(notification)}
                type="button"
              >
                <Trash2 size={14} /> Remove
              </button>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}
