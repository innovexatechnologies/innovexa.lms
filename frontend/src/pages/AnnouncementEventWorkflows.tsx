import { useState, type FormEvent } from 'react'
import { Check, Plus } from 'lucide-react'
import type { PortalRole } from '../lib/supabase'
import { supabase } from '../lib/supabase'

type CourseOption = { id: string; title: string }

export function AnnouncementComposer({
  role,
  userId,
  courses,
  onChanged,
}: {
  role: PortalRole
  userId: string
  courses: CourseOption[]
  onChanged: () => void
}) {
  const isAdmin = role === 'admin'
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [courseId, setCourseId] = useState('')
  const [audience, setAudience] = useState<string[]>(['student', 'teacher'])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  function toggleAudience(value: string) {
    setAudience((current) =>
      current.includes(value)
        ? current.filter((roleName) => roleName !== value)
        : [...current, value],
    )
  }

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    if ((!isAdmin && !courseId) || audience.length === 0) {
      setError('Choose a course and at least one audience role.')
      return
    }
    setSaving(true)
    setError('')
    setNotice('')
    const { error: publishError } = await supabase.from('announcements').insert({
      title: title.trim(),
      body: body.trim(),
      course_id: courseId || null,
      audience_roles: audience,
      published_at: new Date().toISOString(),
      created_by: userId,
    })
    setSaving(false)
    if (publishError) {
      setError(publishError.message)
      return
    }
    setTitle('')
    setBody('')
    setCourseId('')
    setNotice('Announcement published.')
    onChanged()
  }

  return (
    <form className="dashboard-form announcement-composer" onSubmit={(event) => void publish(event)}>
      <div className="dashboard-form-heading">
        <strong>Publish an announcement</strong>
        <span>Published announcements appear to the selected audience immediately.</span>
      </div>
      {error && <div className="notice notice-error" role="alert">{error}</div>}
      {notice && <div className="notice notice-success" role="status"><Check size={15} />{notice}</div>}
      <label>
        Title
        <input maxLength={180} onChange={(event) => setTitle(event.target.value)} required value={title} />
      </label>
      <label>
        Course scope
        <select
          onChange={(event) => setCourseId(event.target.value)}
          required={!isAdmin}
          value={courseId}
        >
          {isAdmin && <option value="">Institute-wide announcement</option>}
          {!isAdmin && <option value="">Choose a course</option>}
          {courses.map((course) => <option key={course.id} value={course.id}>{course.title}</option>)}
        </select>
      </label>
      <label className="dashboard-form-wide">
        Announcement
        <textarea
          maxLength={20000}
          onChange={(event) => setBody(event.target.value)}
          required
          rows={4}
          value={body}
        />
      </label>
      <fieldset className="announcement-audience dashboard-form-wide">
        <legend>Audience</legend>
        {(['student', 'teacher', 'admin'] as const).map((roleName) => (
          <label key={roleName}>
            <input
              checked={audience.includes(roleName)}
              disabled={!isAdmin && roleName === 'admin'}
              onChange={() => toggleAudience(roleName)}
              type="checkbox"
            />
            {roleName[0].toUpperCase() + roleName.slice(1)}
          </label>
        ))}
      </fieldset>
      <button className="dashboard-primary-button" disabled={saving || (!isAdmin && courses.length === 0)} type="submit">
        {saving ? 'Publishing…' : <><Plus size={15} /> Publish announcement</>}
      </button>
    </form>
  )
}
