import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { ArrowLeft, Archive, Edit3, Plus, Search, Trash2, Video } from 'lucide-react'
import type { PortalRole, UserProfile } from '../lib/supabase'
import { VideoLectureCard } from '../components/VideoLectureCard'
import {
  deleteVideoLecture,
  extractYouTubeVideoId,
  loadAdminVideoLectureCourses,
  loadAdminVideoLectures,
  loadStudentVideoLectures,
  loadTeacherVideoLectures,
  loadVideoLectureCourses,
  saveVideoLecture,
  updateVideoLectureStatus,
  validateVideoLectureCover,
  type AdminVideoLectureCourse,
  type VideoLecture,
  type VideoLectureCourse,
  type VideoLectureSaveInput,
  type VideoLectureStatus,
  type VideoLectureStatusFilter,
} from '../services/videoLecturesService'

const statusFilters: VideoLectureStatusFilter[] = [
  'all',
  'published',
  'draft',
  'archived',
]

function statusLabel(status: VideoLectureStatusFilter): string {
  return status === 'all' ? 'All statuses' : status[0].toUpperCase() + status.slice(1)
}

function formatDate(value: string | null): string {
  if (!value) return 'No lectures yet'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date)
}

function messageFromError(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

function LoadingMessage({ message }: { message: string }) {
  return (
    <div className="table-loading" role="status">
      <span className="loading-spinner" /> {message}
    </div>
  )
}

function EmptyMessage({ title, message }: { title: string; message: string }) {
  return (
    <div className="empty-state">
      <Video aria-hidden="true" size={25} />
      <strong>{title}</strong>
      <span>{message}</span>
    </div>
  )
}

export function VideoLecturesModule({
  profile,
  role,
}: {
  profile: UserProfile
  role: PortalRole
}) {
  if (role === 'admin') return <AdminVideoLectures />
  if (role === 'teacher') return <TeacherVideoLectures profile={profile} />
  return <StudentVideoLectures profile={profile} />
}

function TeacherVideoLectures({ profile }: { profile: UserProfile }) {
  const [courses, setCourses] = useState<VideoLectureCourse[]>([])
  const [lectures, setLectures] = useState<VideoLecture[]>([])
  const [courseFilter, setCourseFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState<VideoLectureStatusFilter>('all')
  const [editing, setEditing] = useState<VideoLecture | null>(null)
  const [creating, setCreating] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [courseRows, lectureRows] = await Promise.all([
        loadVideoLectureCourses('teacher', profile.id),
        loadTeacherVideoLectures(profile.id, courseFilter, statusFilter),
      ])
      setCourses(courseRows)
      setLectures(lectureRows)
    } catch (loadError) {
      setError(messageFromError(loadError, 'Could not load your video lectures.'))
    } finally {
      setLoading(false)
    }
  }, [courseFilter, profile.id, statusFilter])

  useEffect(() => {
    void load()
  }, [load])

  async function afterSave(cleanupError: string | null) {
    setCreating(false)
    setEditing(null)
    setNotice(cleanupError
      ? `Video lecture saved, but its previous cover could not be removed: ${cleanupError}`
      : 'Video lecture saved.')
    await load()
  }

  async function changeStatus(lecture: VideoLecture, status: VideoLectureStatus) {
    setError('')
    setNotice('')
    try {
      await updateVideoLectureStatus(lecture.id, status, profile.id, 'teacher')
      setNotice(`Lecture marked ${status}.`)
      await load()
    } catch (statusError) {
      setError(messageFromError(statusError, 'Could not update this lecture.'))
    }
  }

  async function remove(lecture: VideoLecture) {
    if (!window.confirm(`Delete "${lecture.title}"? This cannot be undone.`)) return
    setError('')
    setNotice('')
    try {
      const cleanupError = await deleteVideoLecture(
        lecture.id,
        lecture.thumbnail_path,
        profile.id,
        'teacher',
      )
      setNotice(cleanupError
        ? `Lecture deleted, but its cover could not be removed: ${cleanupError}`
        : 'Video lecture deleted.')
      await load()
    } catch (deleteError) {
      setError(messageFromError(deleteError, 'Could not delete this lecture.'))
    }
  }

  const showEditor = creating || editing !== null

  return (
    <div className="video-lectures-module">
      <div className="video-lectures-heading">
        <div>
          <h2>Video lecture cards</h2>
          <p>Create and manage YouTube lectures for courses assigned to you.</p>
        </div>
        {!showEditor && (
          <button
            className="dashboard-primary-button"
            disabled={courses.length === 0}
            onClick={() => {
              setEditing(null)
              setCreating(true)
              setNotice('')
            }}
            type="button"
          >
            <Plus aria-hidden="true" size={16} /> Add video lecture
          </button>
        )}
      </div>
      {error && <div className="notice notice-error" role="alert">{error}</div>}
      {notice && <div className="notice notice-success" role="status">{notice}</div>}
      {showEditor ? (
        <VideoLectureEditor
          actorId={profile.id}
          actorRole="teacher"
          courses={courses}
          initial={editing}
          onCancel={() => {
            setCreating(false)
            setEditing(null)
          }}
          onSaved={afterSave}
        />
      ) : (
        <>
          <div className="video-lecture-filters">
            <label>
              Course / batch
              <select onChange={(event) => setCourseFilter(event.target.value)} value={courseFilter}>
                <option value="all">All assigned courses</option>
                {courses.map((course) => (
                  <option key={course.id} value={course.id}>{course.title}</option>
                ))}
              </select>
            </label>
            <label>
              Status
              <select
                onChange={(event) => setStatusFilter(event.target.value as VideoLectureStatusFilter)}
                value={statusFilter}
              >
                {statusFilters.map((status) => (
                  <option key={status} value={status}>{statusLabel(status)}</option>
                ))}
              </select>
            </label>
          </div>
          {courses.length === 0 && !loading ? (
            <EmptyMessage
              title="No courses assigned"
              message="An administrator must assign a course before you can create video lectures."
            />
          ) : loading ? (
            <LoadingMessage message="Loading your video lectures…" />
          ) : lectures.length === 0 ? (
            <EmptyMessage
              title="No video lectures match these filters"
              message="Create a lecture card or choose another course or status."
            />
          ) : (
            <div className="video-lecture-grid">
              {lectures.map((lecture) => (
                <VideoLectureCard
                  actions={(
                    <div className="video-lecture-actions">
                      <button
                        className="small-action"
                        onClick={() => {
                          setEditing(lecture)
                          setCreating(false)
                          setNotice('')
                        }}
                        type="button"
                      >
                        <Edit3 aria-hidden="true" size={14} /> Edit
                      </button>
                      {lecture.status === 'draft' && (
                        <button
                          className="small-action small-action-approve"
                          onClick={() => void changeStatus(lecture, 'published')}
                          type="button"
                        >
                          Publish
                        </button>
                      )}
                      {lecture.status !== 'archived' && (
                        <button
                          className="small-action"
                          onClick={() => void changeStatus(lecture, 'archived')}
                          type="button"
                        >
                          <Archive aria-hidden="true" size={14} /> Archive
                        </button>
                      )}
                      <button
                        className="small-action small-action-reject"
                        onClick={() => void remove(lecture)}
                        type="button"
                      >
                        <Trash2 aria-hidden="true" size={14} /> Delete
                      </button>
                    </div>
                  )}
                  key={lecture.id}
                  lecture={lecture}
                />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}

function StudentVideoLectures({ profile }: { profile: UserProfile }) {
  const [courses, setCourses] = useState<VideoLectureCourse[]>([])
  const [courseFilter, setCourseFilter] = useState('all')
  const [lectures, setLectures] = useState<VideoLecture[]>([])
  const [loadingCourses, setLoadingCourses] = useState(true)
  const [loadingLectures, setLoadingLectures] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    async function loadCourses() {
      setLoadingCourses(true)
      try {
        const nextCourses = await loadVideoLectureCourses('student', profile.id)
        if (active) setCourses(nextCourses)
      } catch (loadError) {
        if (active) setError(messageFromError(loadError, 'Could not load your courses.'))
      } finally {
        if (active) setLoadingCourses(false)
      }
    }
    void loadCourses()
    return () => {
      active = false
    }
  }, [profile.id])

  useEffect(() => {
    let active = true
    async function loadLectures() {
      setLoadingLectures(true)
      setError('')
      try {
        const nextLectures = await loadStudentVideoLectures(profile.id, courseFilter)
        if (active) setLectures(nextLectures)
      } catch (loadError) {
        if (active) setError(messageFromError(loadError, 'Could not load published video lectures.'))
      } finally {
        if (active) setLoadingLectures(false)
      }
    }
    void loadLectures()
    return () => {
      active = false
    }
  }, [courseFilter, profile.id])

  return (
    <div className="video-lectures-module">
      <div className="video-lectures-heading">
        <div>
          <h2>Video lectures</h2>
          <p>Watch published lectures from your approved course enrollments.</p>
        </div>
      </div>
      {error && <div className="notice notice-error" role="alert">{error}</div>}
      <div className="video-lecture-filters">
        <label>
          Course / batch
          <select
            disabled={loadingCourses || courses.length === 0}
            onChange={(event) => setCourseFilter(event.target.value)}
            value={courseFilter}
          >
            <option value="all">All enrolled courses</option>
            {courses.map((course) => (
              <option key={course.id} value={course.id}>{course.title}</option>
            ))}
          </select>
        </label>
      </div>
      {loadingCourses || loadingLectures ? (
        <LoadingMessage message="Loading published lectures…" />
      ) : courses.length === 0 ? (
        <EmptyMessage
          title="No approved course enrollments"
          message="Published video lectures will appear after an administrator approves your course enrollment."
        />
      ) : lectures.length === 0 ? (
        <EmptyMessage
          title="No published video lectures yet"
          message="Your teachers' published lecture cards will appear here."
        />
      ) : (
        <div className="video-lecture-grid">
          {lectures.map((lecture) => (
            <VideoLectureCard key={lecture.id} lecture={lecture} />
          ))}
        </div>
      )}
    </div>
  )
}

function AdminVideoLectures() {
  const [courses, setCourses] = useState<AdminVideoLectureCourse[]>([])
  const [selectedCourseId, setSelectedCourseId] = useState('')
  const [lectures, setLectures] = useState<VideoLecture[]>([])
  const [statusFilter, setStatusFilter] = useState<VideoLectureStatusFilter>('all')
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<VideoLecture | null>(null)
  const [loadingCourses, setLoadingCourses] = useState(true)
  const [loadingLectures, setLoadingLectures] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)

  const loadCourses = useCallback(async () => {
    setLoadingCourses(true)
    setError('')
    try {
      setCourses(await loadAdminVideoLectureCourses())
    } catch (loadError) {
      setError(messageFromError(loadError, 'Could not load course lecture summaries.'))
    } finally {
      setLoadingCourses(false)
    }
  }, [refreshKey])

  const loadLectures = useCallback(async () => {
    if (!selectedCourseId) return
    setLoadingLectures(true)
    setError('')
    try {
      setLectures(await loadAdminVideoLectures(selectedCourseId, statusFilter))
    } catch (loadError) {
      setError(messageFromError(loadError, 'Could not load this course’s video lectures.'))
    } finally {
      setLoadingLectures(false)
    }
  }, [refreshKey, selectedCourseId, statusFilter])

  useEffect(() => {
    void loadCourses()
  }, [loadCourses])

  useEffect(() => {
    void loadLectures()
  }, [loadLectures])

  async function afterSave(cleanupError: string | null) {
    setEditing(null)
    setNotice(cleanupError
      ? `Video lecture updated, but its previous cover could not be removed: ${cleanupError}`
      : 'Video lecture updated.')
    setRefreshKey((current) => current + 1)
    await loadLectures()
  }

  async function archive(lecture: VideoLecture) {
    setError('')
    setNotice('')
    try {
      await updateVideoLectureStatus(lecture.id, 'archived', '', 'admin')
      setNotice('Video lecture archived.')
      setRefreshKey((current) => current + 1)
      await loadLectures()
    } catch (archiveError) {
      setError(messageFromError(archiveError, 'Could not archive this lecture.'))
    }
  }

  async function remove(lecture: VideoLecture) {
    if (!window.confirm(`Delete "${lecture.title}"? This cannot be undone.`)) return
    setError('')
    setNotice('')
    try {
      const cleanupError = await deleteVideoLecture(
        lecture.id,
        lecture.thumbnail_path,
        '',
        'admin',
      )
      setNotice(cleanupError
        ? `Lecture deleted, but its cover could not be removed: ${cleanupError}`
        : 'Video lecture deleted.')
      setRefreshKey((current) => current + 1)
      await loadLectures()
    } catch (deleteError) {
      setError(messageFromError(deleteError, 'Could not delete this lecture.'))
    }
  }

  const filteredLectures = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    if (!query) return lectures
    return lectures.filter((lecture) => [
      lecture.title,
      lecture.short_description,
      lecture.topic ?? '',
      lecture.teacher_name ?? '',
      lecture.teacher_unique_code ?? '',
    ].some((value) => value.toLocaleLowerCase().includes(query)))
  }, [lectures, search])

  const selectedCourse = courses.find((course) => course.id === selectedCourseId) ?? null

  return (
    <div className="video-lectures-module">
      <div className="video-lectures-heading">
        <div>
          <h2>Video lectures</h2>
          <p>Review course lecture activity and manage published content.</p>
        </div>
      </div>
      {error && <div className="notice notice-error" role="alert">{error}</div>}
      {notice && <div className="notice notice-success" role="status">{notice}</div>}
      {loadingCourses ? (
        <LoadingMessage message="Loading courses and lecture counts…" />
      ) : selectedCourseId ? (
        <section className="video-lecture-admin-detail">
          <div className="video-lecture-detail-heading">
            <button
              className="small-action"
              onClick={() => {
                setSelectedCourseId('')
                setEditing(null)
                setSearch('')
              }}
              type="button"
            >
              <ArrowLeft aria-hidden="true" size={15} /> All courses
            </button>
            <div>
              <h3>{selectedCourse?.title ?? 'Course lectures'}</h3>
              <p>
                {selectedCourse?.categoryName ?? 'Course'} ·
                {' '}{selectedCourse?.teacherName ?? 'Unassigned instructor'}
                {selectedCourse?.teacherUniqueCode ? ` · ${selectedCourse.teacherUniqueCode}` : ''}
              </p>
            </div>
          </div>
          {editing && selectedCourse && (
            <VideoLectureEditor
              actorId=""
              actorRole="admin"
              courses={courses}
              initial={editing}
              onCancel={() => setEditing(null)}
              onSaved={afterSave}
            />
          )}
          <div className="video-lecture-admin-filters">
            <label>
              Search lectures
              <span className="video-lecture-search">
                <Search aria-hidden="true" size={15} />
                <input
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Title, instructor, topic…"
                  type="search"
                  value={search}
                />
              </span>
            </label>
            <label>
              Status
              <select
                onChange={(event) => setStatusFilter(event.target.value as VideoLectureStatusFilter)}
                value={statusFilter}
              >
                {statusFilters.map((status) => (
                  <option key={status} value={status}>{statusLabel(status)}</option>
                ))}
              </select>
            </label>
          </div>
          {loadingLectures ? (
            <LoadingMessage message="Loading course lectures…" />
          ) : filteredLectures.length === 0 ? (
            <EmptyMessage
              title="No lectures match this view"
              message="Try a different search or status, or check back after a teacher adds a lecture."
            />
          ) : (
            <div className="video-lecture-grid">
              {filteredLectures.map((lecture) => (
                <VideoLectureCard
                  actions={(
                    <div className="video-lecture-actions">
                      <button
                        className="small-action"
                        onClick={() => setEditing(lecture)}
                        type="button"
                      >
                        <Edit3 aria-hidden="true" size={14} /> Edit
                      </button>
                      {lecture.status !== 'archived' && (
                        <button
                          className="small-action"
                          onClick={() => void archive(lecture)}
                          type="button"
                        >
                          <Archive aria-hidden="true" size={14} /> Archive
                        </button>
                      )}
                      <button
                        className="small-action small-action-reject"
                        onClick={() => void remove(lecture)}
                        type="button"
                      >
                        <Trash2 aria-hidden="true" size={14} /> Delete
                      </button>
                    </div>
                  )}
                  key={lecture.id}
                  lecture={lecture}
                />
              ))}
            </div>
          )}
        </section>
      ) : courses.length === 0 ? (
        <EmptyMessage
          title="No courses available"
          message="Create or assign a course before managing video lectures."
        />
      ) : (
        <div className="video-lecture-course-grid">
          {courses.map((course) => (
            <button
              className="video-lecture-course-card"
              key={course.id}
              onClick={() => {
                setSelectedCourseId(course.id)
                setStatusFilter('all')
                setSearch('')
              }}
              type="button"
            >
              <span className="video-lecture-course-category">{course.categoryName}</span>
              <strong>{course.title}</strong>
              <span className="video-lecture-course-teacher">
                {course.teacherName ?? 'Unassigned instructor'}
                {course.teacherUniqueCode ? ` · ${course.teacherUniqueCode}` : ''}
              </span>
              <span className="video-lecture-course-counts">
                <span>{course.published_count} published</span>
                <span>{course.draft_count} drafts</span>
                <span>{course.archived_count} archived</span>
              </span>
              <span className="video-lecture-course-updated">
                Updated {formatDate(course.last_updated_at)}
              </span>
              <span className="video-lecture-course-open">View lectures <ArrowLeft aria-hidden="true" size={14} /></span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function VideoLectureEditor({
  actorId,
  actorRole,
  courses,
  initial,
  onCancel,
  onSaved,
}: {
  actorId: string
  actorRole: 'admin' | 'teacher'
  courses: VideoLectureCourse[]
  initial: VideoLecture | null
  onCancel: () => void
  onSaved: (cleanupError: string | null) => Promise<void>
}) {
  const [courseId, setCourseId] = useState(initial?.course_id ?? courses[0]?.id ?? '')
  const [title, setTitle] = useState(initial?.title ?? '')
  const [shortDescription, setShortDescription] = useState(initial?.short_description ?? '')
  const [topic, setTopic] = useState(initial?.topic ?? '')
  const [lectureDate, setLectureDate] = useState(
    initial?.lecture_date ?? new Date().toISOString().slice(0, 10),
  )
  const [duration, setDuration] = useState(
    initial?.duration_minutes === null || initial?.duration_minutes === undefined
      ? ''
      : String(initial.duration_minutes),
  )
  const [youtubeUrl, setYoutubeUrl] = useState(initial?.youtube_url ?? '')
  const [status, setStatus] = useState<VideoLectureStatus>(initial?.status ?? 'draft')
  const [coverFile, setCoverFile] = useState<File | null>(null)
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null)
  const [clearCover, setClearCover] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    return () => {
      if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl)
    }
  }, [coverPreviewUrl])

  const selectedCourse = courses.find((course) => course.id === courseId)
  const teacherId = actorRole === 'teacher'
    ? actorId
    : selectedCourse?.teacherId
      ?? (initial?.course_id === courseId ? initial.teacher_id : '')
  const previewVideoId = extractYouTubeVideoId(youtubeUrl)
  const previewLecture: VideoLecture = {
    id: initial?.id ?? 'preview',
    course_id: courseId,
    teacher_id: teacherId,
    title: title || 'Your lecture title',
    short_description: shortDescription,
    topic: topic || null,
    lecture_date: lectureDate,
    duration_minutes: duration ? Number(duration) : null,
    youtube_url: previewVideoId
      ? `https://www.youtube.com/watch?v=${previewVideoId}`
      : '',
    thumbnail_path: clearCover ? null : initial?.thumbnail_path ?? null,
    thumbnail_url: clearCover ? null : initial?.thumbnail_url ?? null,
    status,
    updated_at: initial?.updated_at ?? new Date().toISOString(),
    course_title: selectedCourse?.title ?? null,
    category_name: selectedCourse?.categoryName ?? null,
    teacher_name: selectedCourse?.teacherName ?? null,
    teacher_unique_code: selectedCourse?.teacherUniqueCode ?? null,
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setError('')
    const input: VideoLectureSaveInput = {
      actorId,
      actorRole,
      id: initial?.id,
      courseId,
      teacherId,
      title,
      shortDescription,
      topic: topic || null,
      lectureDate,
      durationMinutes: duration ? Number(duration) : null,
      youtubeUrl,
      status,
      coverFile,
      clearCover,
      previousCoverPath: initial?.thumbnail_path ?? null,
    }
    try {
      const result = await saveVideoLecture(input)
      await onSaved(result.cleanupError)
    } catch (saveError) {
      setError(messageFromError(saveError, 'Could not save this video lecture.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="video-lecture-editor">
      <div className="video-lecture-editor-heading">
        <div>
          <h3>{initial ? 'Edit video lecture' : 'Create video lecture'}</h3>
          <p>Changes are saved to this course’s video lecture cards.</p>
        </div>
        <button className="small-action" onClick={onCancel} type="button">Cancel</button>
      </div>
      {error && <div className="notice notice-error" role="alert">{error}</div>}
      <div className="video-lecture-editor-layout">
        <form className="video-lecture-form" onSubmit={(event) => void submit(event)}>
          <label>
            Course / batch
            <select
              disabled={actorRole === 'teacher' || courses.length === 0}
              onChange={(event) => setCourseId(event.target.value)}
              required
              value={courseId}
            >
              <option value="">Choose a course</option>
              {courses.map((course) => (
                <option key={course.id} value={course.id}>{course.title}</option>
              ))}
            </select>
          </label>
          <label>
            Lecture title
            <input
              maxLength={140}
              minLength={5}
              onChange={(event) => setTitle(event.target.value)}
              required
              value={title}
            />
          </label>
          <label>
            Short description
            <textarea
              maxLength={500}
              onChange={(event) => setShortDescription(event.target.value)}
              rows={3}
              value={shortDescription}
            />
            <span className="video-lecture-character-count">{shortDescription.length}/500</span>
          </label>
          <div className="video-lecture-form-row">
            <label>
              Lecture date
              <input
                onChange={(event) => setLectureDate(event.target.value)}
                required
                type="date"
                value={lectureDate}
              />
            </label>
            <label>
              Duration (minutes)
              <input
                max={1440}
                min={1}
                onChange={(event) => setDuration(event.target.value)}
                type="number"
                value={duration}
              />
            </label>
          </div>
          <label>
            Topic (optional)
            <input
              maxLength={120}
              onChange={(event) => setTopic(event.target.value)}
              value={topic}
            />
          </label>
          <label>
            YouTube URL
            <input
              onChange={(event) => setYoutubeUrl(event.target.value)}
              placeholder="https://www.youtube.com/watch?v=…"
              required
              type="url"
              value={youtubeUrl}
            />
          </label>
          <label>
            Status
            <select onChange={(event) => setStatus(event.target.value as VideoLectureStatus)} value={status}>
              <option value="draft">Draft</option>
              <option value="published">Published</option>
              <option value="archived">Archived</option>
            </select>
          </label>
          <div className="video-lecture-cover-editor">
            <strong>Cover image</strong>
            <span>JPEG, PNG, or WebP · Maximum 2 MB. YouTube thumbnail is used when no cover is set.</span>
            <label className="video-lecture-file-label">
              {coverFile ? 'Choose a different cover' : 'Upload cover image'}
              <input
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0] ?? null
                  event.currentTarget.value = ''
                  if (!file) return
                  try {
                    validateVideoLectureCover(file)
                    setError('')
                    setCoverFile(file)
                    setClearCover(false)
                    setCoverPreviewUrl(URL.createObjectURL(file))
                  } catch (fileError) {
                    setError(messageFromError(fileError, 'Could not use this cover image.'))
                  }
                }}
                type="file"
              />
            </label>
            {(coverFile || initial?.thumbnail_path) && (
              <button
                className="small-action"
                onClick={() => {
                  setCoverFile(null)
                  setCoverPreviewUrl(null)
                  setClearCover(true)
                }}
                type="button"
              >
                Use YouTube thumbnail instead
              </button>
            )}
          </div>
          <div className="video-lecture-editor-actions">
            <button className="small-action" onClick={onCancel} type="button">Cancel</button>
            <button
              className="dashboard-primary-button"
              disabled={saving || !courses.length}
              type="submit"
            >
              {saving ? 'Saving…' : initial ? 'Save changes' : 'Create lecture'}
            </button>
          </div>
        </form>
        <div className="video-lecture-live-preview">
          <span>Live preview</span>
          <VideoLectureCard
            lecture={previewLecture}
            previewImageUrl={coverPreviewUrl}
          />
        </div>
      </div>
    </section>
  )
}
