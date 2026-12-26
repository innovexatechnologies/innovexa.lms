import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  AlertCircle,
  Archive,
  Bell,
  Check,
  Eye,
  EyeOff,
  FileText,
  Pin,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import type { PortalRole, UserProfile } from '../lib/supabase'
import {
  createAnnouncement,
  deleteAnnouncement,
  loadAnnouncementBatches,
  loadAnnouncements,
  markAnnouncementsRead,
  updateAnnouncement,
  type AnnouncementBatch,
  type AnnouncementCategory,
  type AnnouncementRecord,
  type AnnouncementScope,
  type AnnouncementStatus,
} from '../services/announcementService'

const categories: AnnouncementCategory[] = [
  'holiday',
  'urgent',
  'general',
  'class_update',
  'exam',
]

function categoryLabel(category: AnnouncementCategory) {
  return category === 'class_update'
    ? 'Class update'
    : category[0].toUpperCase() + category.slice(1)
}

function formatDate(value: string | null) {
  if (!value) return 'No expiry'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

export function AnnouncementModule({
  profile,
  role,
  onUnreadChange,
}: {
  profile: UserProfile
  role: PortalRole
  onUnreadChange: () => void
}) {
  const [records, setRecords] = useState<AnnouncementRecord[]>([])
  const [batches, setBatches] = useState<AnnouncementBatch[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [teacherTab, setTeacherTab] = useState<'my-batch' | 'admin-notices'>('my-batch')
  const [adminAuthorFilter, setAdminAuthorFilter] = useState<'all' | 'admin' | 'teacher'>('all')
  const [adminStatusFilter, setAdminStatusFilter] = useState<AnnouncementStatus | 'all'>('all')
  const [categoryFilter, setCategoryFilter] = useState<AnnouncementCategory | 'all'>('all')
  const [createOpen, setCreateOpen] = useState(false)
  const [editTarget, setEditTarget] = useState<AnnouncementRecord | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<AnnouncementRecord | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)

  const refresh = useCallback(() => setRefreshKey((value) => value + 1), [])

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setError('')
      try {
        const view = role === 'student'
          ? 'feed'
          : role === 'teacher'
            ? teacherTab
            : 'all'
        const [nextRecords, nextBatches] = await Promise.all([
          loadAnnouncements({
            role,
            userId: profile.id,
            view,
            status: role === 'student' ? 'published' : 'all',
          }),
          role === 'admin' || role === 'teacher'
            ? loadAnnouncementBatches(role, profile.id)
            : Promise.resolve([]),
        ])
        if (!active) return
        setRecords(nextRecords)
        setBatches(nextBatches)
        if (role === 'student') {
          await markAnnouncementsRead(
            profile.id,
            nextRecords.map((record) => record.id),
          )
          onUnreadChange()
        }
      } catch (loadError) {
        if (active) {
          setError(loadError instanceof Error ? loadError.message : 'Could not load announcements.')
        }
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [onUnreadChange, profile.id, refreshKey, role, teacherTab])

  const visibleRecords = useMemo(() => records.filter((record) => {
    if (role === 'admin' && adminAuthorFilter !== 'all' && record.author_role !== adminAuthorFilter) {
      return false
    }
    if (role === 'admin' && adminStatusFilter !== 'all' && record.status !== adminStatusFilter) {
      return false
    }
    return categoryFilter === 'all' || record.category === categoryFilter
  }), [adminAuthorFilter, adminStatusFilter, categoryFilter, records, role])

  async function changeStatus(record: AnnouncementRecord, status: AnnouncementStatus) {
    setError('')
    setNotice('')
    try {
      await updateAnnouncement(record.id, { status })
      setNotice(status === 'published'
        ? 'Announcement published.'
        : status === 'hidden'
          ? 'Announcement hidden.'
          : 'Announcement archived.')
      refresh()
    } catch (statusError) {
      setError(statusError instanceof Error ? statusError.message : 'Could not update the announcement.')
    }
  }

  async function togglePinned(record: AnnouncementRecord) {
    setError('')
    try {
      await updateAnnouncement(record.id, { isPinned: !record.is_pinned })
      setNotice(record.is_pinned ? 'Announcement unpinned.' : 'Announcement pinned.')
      refresh()
    } catch (pinError) {
      setError(pinError instanceof Error ? pinError.message : 'Could not pin the announcement.')
    }
  }

  async function remove() {
    if (!deleteTarget) return
    setError('')
    try {
      await deleteAnnouncement(deleteTarget.id)
      setDeleteTarget(null)
      setNotice('Announcement deleted.')
      refresh()
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'Could not delete the announcement.')
    }
  }

  if (loading) {
    return (
      <div className="table-loading" role="status">
        <span className="loading-spinner" /> Loading announcements…
      </div>
    )
  }

  return (
    <div className="announcement-module">
      {error && <div className="notice notice-error" role="alert"><AlertCircle size={16} /> {error}</div>}
      {notice && <div className="notice notice-success" role="status"><Check size={16} /> {notice}</div>}

      {role === 'admin' && (
        <>
          <div className="announcement-toolbar">
            <div>
              <h2>Institute announcement monitoring</h2>
              <p>Create notices and manage Admin/Teacher announcements.</p>
            </div>
            <button className="dashboard-primary-button" onClick={() => setCreateOpen(true)} type="button">
              <Plus size={15} /> Create announcement
            </button>
          </div>
          <div className="announcement-filters">
            <label>
              Author
              <select
                onChange={(event) => setAdminAuthorFilter(event.target.value as typeof adminAuthorFilter)}
                value={adminAuthorFilter}
              >
                <option value="all">Admin + Teacher</option>
                <option value="admin">Admin</option>
                <option value="teacher">Teacher</option>
              </select>
            </label>
            <label>
              Status
              <select
                onChange={(event) => setAdminStatusFilter(event.target.value as typeof adminStatusFilter)}
                value={adminStatusFilter}
              >
                <option value="all">All statuses</option>
                <option value="published">Published</option>
                <option value="hidden">Hidden</option>
                <option value="archived">Archived</option>
              </select>
            </label>
            <label>
              Category
              <select
                onChange={(event) => setCategoryFilter(event.target.value as typeof categoryFilter)}
                value={categoryFilter}
              >
                <option value="all">All categories</option>
                {categories.map((category) => (
                  <option key={category} value={category}>{categoryLabel(category)}</option>
                ))}
              </select>
            </label>
          </div>
        </>
      )}

      {role === 'teacher' && (
        <>
          <div className="announcement-toolbar">
            <div>
              <h2>Announcements</h2>
              <p>Manage your assigned batch notices or read Admin notices.</p>
            </div>
            {teacherTab === 'my-batch' && (
              <button className="dashboard-primary-button" onClick={() => setCreateOpen(true)} type="button">
                <Plus size={15} /> Create batch notice
              </button>
            )}
          </div>
          <div className="announcement-tabs">
            <button
              className={teacherTab === 'my-batch' ? 'selected' : ''}
              onClick={() => setTeacherTab('my-batch')}
              type="button"
            >
              My Batch Announcements
            </button>
            <button
              className={teacherTab === 'admin-notices' ? 'selected' : ''}
              onClick={() => setTeacherTab('admin-notices')}
              type="button"
            >
              Admin Notices
            </button>
          </div>
        </>
      )}

      {role === 'student' && (
        <div className="announcement-toolbar">
          <div>
            <h2>Announcements</h2>
            <p>Pinned notices appear first. Institute and Class notices are clearly separated.</p>
          </div>
          <span className="announcement-unread"><Bell size={15} /> {visibleRecords.length} visible</span>
        </div>
      )}

      {!visibleRecords.length ? (
        <div className="empty-state">
          <Bell size={25} />
          <strong>No announcements found</strong>
          <span>New notices matching this view will appear here.</span>
        </div>
      ) : (
        <div className="announcement-feed">
          {visibleRecords.map((record) => (
            <AnnouncementCard
              key={record.id}
              onDelete={() => setDeleteTarget(record)}
              onEdit={() => setEditTarget(record)}
              onStatus={(status) => void changeStatus(record, status)}
              onTogglePinned={() => void togglePinned(record)}
              record={record}
              role={role}
              teacherTab={teacherTab}
            />
          ))}
        </div>
      )}

      {createOpen && (
        <AnnouncementEditor
          batches={batches}
          onClose={() => setCreateOpen(false)}
          onSaved={() => {
            setCreateOpen(false)
            setNotice('Announcement published.')
            refresh()
          }}
          profile={profile}
          role={role}
        />
      )}
      {editTarget && (
        <AnnouncementEditor
          batches={batches}
          editTarget={editTarget}
          onClose={() => setEditTarget(null)}
          onSaved={() => {
            setEditTarget(null)
            setNotice('Announcement updated.')
            refresh()
          }}
          profile={profile}
          role={role}
        />
      )}
      {deleteTarget && (
        <AnnouncementConfirm
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => void remove()}
          title={deleteTarget.title}
        />
      )}
    </div>
  )
}

function AnnouncementCard({
  record,
  role,
  teacherTab,
  onEdit,
  onDelete,
  onStatus,
  onTogglePinned,
}: {
  record: AnnouncementRecord
  role: PortalRole
  teacherTab: 'my-batch' | 'admin-notices'
  onEdit: () => void
  onDelete: () => void
  onStatus: (status: AnnouncementStatus) => void
  onTogglePinned: () => void
}) {
  const source = record.author_role === 'admin' ? 'Institute' : 'Class'
  const canManage = role === 'admin'
    || (role === 'teacher' && teacherTab === 'my-batch' && record.author_role === 'teacher')

  return (
    <article className={`announcement-card${record.is_pinned ? ' announcement-card-pinned' : ''}`}>
      <div className="announcement-card-heading">
        <div>
          <span className={`announcement-source announcement-source-${record.author_role}`}>
            {source}
          </span>
          <span className={`announcement-category announcement-category-${record.category}`}>
            {categoryLabel(record.category)}
          </span>
          {record.batch && <span className="announcement-batch">{record.batch.title}</span>}
          {record.is_pinned && <span className="announcement-pinned"><Pin size={12} /> Pinned</span>}
        </div>
        <span className={`status-pill status-${record.status}`}>{record.status}</span>
      </div>
      <h3>{record.title}</h3>
      <p>{record.body}</p>
      <div className="announcement-card-meta">
        <span>{record.author?.full_name ?? 'INNOVEXA.LMS'}</span>
        <span>{formatDate(record.created_at)}</span>
        {record.expires_at && <span>Expires {formatDate(record.expires_at)}</span>}
      </div>
      {canManage && (
        <div className="announcement-card-actions">
          <button className="small-action" onClick={onTogglePinned} type="button">
            <Pin size={14} /> {record.is_pinned ? 'Unpin' : 'Pin'}
          </button>
          {role === 'admin' && record.status !== 'archived' && (
            <button
              className="small-action"
              onClick={() => onStatus(record.status === 'published' ? 'hidden' : 'published')}
              type="button"
            >
              {record.status === 'published' ? <EyeOff size={14} /> : <Eye size={14} />}
              {record.status === 'published' ? 'Hide' : 'Unhide'}
            </button>
          )}
          {role === 'admin' && record.status !== 'archived' && (
            <button className="small-action" onClick={() => onStatus('archived')} type="button">
              <Archive size={14} /> Archive
            </button>
          )}
          {(role === 'admin' || role === 'teacher') && (
            <button className="small-action" onClick={onEdit} type="button">
              <FileText size={14} /> Edit
            </button>
          )}
          <button className="small-action small-action-reject" onClick={onDelete} type="button">
            <Trash2 size={14} /> Delete
          </button>
        </div>
      )}
    </article>
  )
}

function AnnouncementEditor({
  profile,
  role,
  batches,
  editTarget,
  onClose,
  onSaved,
}: {
  profile: UserProfile
  role: PortalRole
  batches: AnnouncementBatch[]
  editTarget?: AnnouncementRecord
  onClose: () => void
  onSaved: () => void
}) {
  const [title, setTitle] = useState(editTarget?.title ?? '')
  const [body, setBody] = useState(editTarget?.body ?? '')
  const [scope, setScope] = useState<AnnouncementScope>(
    editTarget?.scope ?? (role === 'teacher' ? 'batch' : 'global'),
  )
  const [batchId, setBatchId] = useState(editTarget?.batch_id ?? '')
  const [category, setCategory] = useState<AnnouncementCategory>(editTarget?.category ?? 'general')
  const [isPinned, setIsPinned] = useState(editTarget?.is_pinned ?? false)
  const [expiresAt, setExpiresAt] = useState(
    editTarget?.expires_at ? editTarget.expires_at.slice(0, 16) : '',
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!title.trim() || !body.trim()) {
      setError('Title and message are required.')
      return
    }
    if (scope === 'batch' && !batchId) {
      setError('Choose a batch for this announcement.')
      return
    }
    if (role === 'teacher' && scope !== 'batch') {
      setError('Teachers can publish only to assigned batches.')
      return
    }
    setSaving(true)
    setError('')
    try {
      const expires = expiresAt ? new Date(expiresAt).toISOString() : null
      if (editTarget) {
        await updateAnnouncement(editTarget.id, {
          scope,
          batchId: scope === 'batch' ? batchId : null,
          category,
          title,
          body,
          isPinned,
          expiresAt: expires,
        })
      } else {
        await createAnnouncement({
          authorId: profile.id,
          authorRole: role === 'admin' ? 'admin' : 'teacher',
          scope,
          batchId: scope === 'batch' ? batchId : null,
          category,
          title,
          body,
          isPinned,
          expiresAt: expires,
          status: 'published',
        })
      }
      onSaved()
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save the announcement.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="announcement-modal-backdrop" role="presentation">
      <section aria-modal="true" className="announcement-modal" role="dialog">
        <header>
          <div>
            <h2>{editTarget ? 'Edit announcement' : 'Create announcement'}</h2>
            <p>Choose the audience and publish clear, timely information.</p>
          </div>
          <button aria-label="Close" onClick={onClose} type="button"><X size={18} /></button>
        </header>
        <form className="dashboard-form" onSubmit={(event) => void save(event)}>
          {error && <div className="notice notice-error" role="alert">{error}</div>}
          <label>
            Title
            <input maxLength={180} onChange={(event) => setTitle(event.target.value)} required value={title} />
          </label>
          <label>
            Category
            <select
              onChange={(event) => setCategory(event.target.value as AnnouncementCategory)}
              value={category}
            >
              {categories.map((item) => (
                <option key={item} value={item}>{categoryLabel(item)}</option>
              ))}
            </select>
          </label>
          {role === 'admin' && (
            <label>
              Audience
              <select
                onChange={(event) => setScope(event.target.value as AnnouncementScope)}
                value={scope}
              >
                <option value="global">All users</option>
                <option value="students_only">Students only</option>
                <option value="teachers_only">Teachers only</option>
                <option value="batch">Specific batch</option>
              </select>
            </label>
          )}
          {(scope === 'batch' || role === 'teacher') && (
            <label>
              Batch
              <select
                onChange={(event) => setBatchId(event.target.value)}
                required
                value={batchId}
              >
                <option value="">Choose a batch</option>
                {batches.map((batch) => (
                  <option key={batch.id} value={batch.id}>{batch.title}</option>
                ))}
              </select>
            </label>
          )}
          <label className="dashboard-form-wide">
            Message
            <textarea
              maxLength={20000}
              onChange={(event) => setBody(event.target.value)}
              required
              rows={5}
              value={body}
            />
          </label>
          <label>
            Expiry (optional)
            <input
              onChange={(event) => setExpiresAt(event.target.value)}
              type="datetime-local"
              value={expiresAt}
            />
          </label>
          <label className="announcement-pin-toggle">
            <input
              checked={isPinned}
              onChange={(event) => setIsPinned(event.target.checked)}
              type="checkbox"
            />
            Pin this announcement
          </label>
          <div className="dashboard-form-actions">
            <button className="dashboard-secondary-button" disabled={saving} onClick={onClose} type="button">
              Cancel
            </button>
            <button className="dashboard-primary-button" disabled={saving} type="submit">
              {saving ? 'Saving…' : editTarget ? 'Save changes' : 'Publish announcement'}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}

function AnnouncementConfirm({
  title,
  onCancel,
  onConfirm,
}: {
  title: string
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <div className="announcement-modal-backdrop" role="presentation">
      <section aria-modal="true" className="announcement-modal announcement-confirm" role="dialog">
        <header>
          <div>
            <h2>Delete announcement?</h2>
            <p>This action cannot be undone.</p>
          </div>
        </header>
        <p>Delete <strong>{title}</strong>?</p>
        <div className="dashboard-form-actions">
          <button className="dashboard-secondary-button" onClick={onCancel} type="button">Cancel</button>
          <button className="dashboard-danger-button" onClick={onConfirm} type="button">
            <Trash2 size={15} /> Delete
          </button>
        </div>
      </section>
    </div>
  )
}
