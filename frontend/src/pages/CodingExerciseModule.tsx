import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Code2,
  FileCode2,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Send,
  ShieldCheck,
} from 'lucide-react'
import type { PortalRole, UserProfile } from '../lib/supabase'
import {
  loadCodingCourses,
  loadCodingExerciseWorkspace,
  executeCodingExercise,
  reviewCodingExerciseSubmission,
  saveCodingExercise,
  saveCodingSubmissionDraft,
  submitCodingExercise,
  type CodingCourseOption,
  type CodingExecutionResult,
  type CodingExercise,
  type CodingExerciseSubmission,
} from '../services/codingExerciseService'

type CodingRole = Extract<PortalRole, 'student' | 'teacher'>

function formatDate(value: string | null) {
  if (!value) return 'No deadline'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

function toLocalDateTime(value: string | null) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16)
}

function toIsoDateTime(value: string) {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

export function CodingExerciseModule({
  profile,
  role,
}: {
  profile: UserProfile
  role: CodingRole
}) {
  const [courses, setCourses] = useState<CodingCourseOption[]>([])
  const [courseId, setCourseId] = useState('')
  const [exercises, setExercises] = useState<CodingExercise[]>([])
  const [submissions, setSubmissions] = useState<CodingExerciseSubmission[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [editingExercise, setEditingExercise] = useState<CodingExercise | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)

  const refresh = useCallback(() => setRefreshKey((value) => value + 1), [])

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setError('')
      try {
        const next = await loadCodingCourses(role, profile.id)
        if (!active) return
        setCourses(next)
        setCourseId((current) =>
          current && next.some((course) => course.id === current)
            ? current
            : next.length === 1 ? next[0].id : '',
        )
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load courses.')
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [profile.id, role])

  useEffect(() => {
    let active = true
    async function load() {
      if (!courseId) {
        setExercises([])
        setSubmissions([])
        return
      }
      setLoading(true)
      setError('')
      try {
        const workspace = await loadCodingExerciseWorkspace(courseId, role, profile.id)
        if (!active) return
        setExercises(workspace.exercises)
        setSubmissions(workspace.submissions)
      } catch (loadError) {
        if (active) {
          setError(loadError instanceof Error
            ? loadError.message
            : 'Could not load coding exercises.')
        }
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [courseId, profile.id, refreshKey, role])

  const selectedCourse = courses.find((course) => course.id === courseId)
  const selectedExercises = useMemo(
    () => exercises.filter((exercise) => exercise.course_id === courseId),
    [courseId, exercises],
  )

  if (loading && !courses.length) {
    return <div className="table-loading" role="status"><span className="loading-spinner" /> Loading courses…</div>
  }
  if (error && !courses.length) {
    return <div className="notice notice-error" role="alert"><AlertCircle size={16} /> {error}</div>
  }
  if (!courses.length) {
    return (
      <div className="empty-state">
        <Code2 size={25} />
        <strong>No assigned courses</strong>
        <span>
          {role === 'student'
            ? 'Approved course enrollments will appear here.'
            : 'An administrator must assign a course before exercises can be published.'}
        </span>
      </div>
    )
  }

  if (!selectedCourse) {
    return (
      <section className="learning-course-selector">
        <div className="learning-section-heading">
          <div>
            <h2>Choose a course</h2>
            <p>Open one course to keep its coding exercises and submissions separate.</p>
          </div>
          <span>{courses.length} courses</span>
        </div>
        <div className="learning-course-grid">
          {courses.map((course) => (
            <button
              className="learning-course-card"
              key={course.id}
              onClick={() => setCourseId(course.id)}
              type="button"
            >
              <span className="learning-course-category">{course.category}</span>
              <strong>{course.title}</strong>
              <span>Open course <Code2 size={15} /></span>
            </button>
          ))}
        </div>
      </section>
    )
  }

  function editExercise(exercise: CodingExercise) {
    setEditingExercise(exercise)
    setFormOpen(true)
    setError('')
    setNotice('')
  }

  function createExercise() {
    setEditingExercise(null)
    setFormOpen(true)
    setError('')
    setNotice('')
  }

  function closeForm() {
    setEditingExercise(null)
    setFormOpen(false)
  }

  async function saveExercise(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const title = String(form.get('title') ?? '').trim()
    const prompt = String(form.get('prompt') ?? '').trim()
    const maxMarks = Number(form.get('maxMarks'))
    const dueLocal = String(form.get('dueAt') ?? '')
    const lateLocal = String(form.get('lateUntil') ?? '')
    const allowLate = form.get('allowLate') === 'on'
    if (!title || !prompt || !Number.isFinite(maxMarks) || maxMarks <= 0) {
      setError('Enter a title, exercise instructions, and a positive marks total.')
      return
    }
    if (dueLocal && !toIsoDateTime(dueLocal)) {
      setError('Enter a valid deadline.')
      return
    }
    if (allowLate && dueLocal && lateLocal && lateLocal < dueLocal) {
      setError('The late-submission cutoff cannot be earlier than the deadline.')
      return
    }

    setSaving(true)
    setError('')
    setNotice('')
    try {
      await saveCodingExercise({
        id: editingExercise?.id,
        courseId,
        createdBy: profile.id,
        title,
        language: String(form.get('language')) as CodingExercise['language'],
        prompt,
        instructions: String(form.get('instructions') ?? ''),
        starterCode: String(form.get('starterCode') ?? ''),
        dueAt: toIsoDateTime(dueLocal),
        allowLateSubmission: allowLate,
        lateUntil: allowLate ? toIsoDateTime(lateLocal) : null,
        maxMarks,
        status: String(form.get('status')) as CodingExercise['status'],
      })
      setNotice(editingExercise ? 'Coding exercise updated.' : 'Coding exercise created.')
      closeForm()
      refresh()
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save this exercise.')
    } finally {
      setSaving(false)
    }
  }

  const submissionsByExercise = new Map<string, CodingExerciseSubmission[]>()
  for (const submission of submissions) {
    submissionsByExercise.set(submission.exercise_id, [
      ...(submissionsByExercise.get(submission.exercise_id) ?? []),
      submission,
    ])
  }

  return (
    <section className="coding-exercise-module">
      <div className="learning-course-bar">
        {courses.length > 1 && (
          <button className="dashboard-text-link" onClick={() => setCourseId('')} type="button">
            <ArrowLeft size={15} /> All courses
          </button>
        )}
        <div>
          <span>Course</span>
          <strong>{selectedCourse.title}</strong>
        </div>
        <span className="assessment-batch-badge">{selectedCourse.category}</span>
      </div>

      <div className="learning-section-heading">
        <div>
          <h2>{role === 'teacher' ? 'Course coding exercises' : 'Practice coding'}</h2>
          <p>
            {role === 'teacher'
              ? 'Create exercises, review student code, and record marks and feedback.'
              : 'Edit your solution, save a draft, and submit it for instructor review.'}
          </p>
        </div>
        {role === 'teacher' && (
          <button
            className="dashboard-primary-button"
            onClick={createExercise}
            type="button"
          >
            <Plus size={15} /> Create exercise
          </button>
        )}
      </div>

      {error && <div className="notice notice-error" role="alert"><AlertCircle size={16} /> {error}</div>}
      {notice && <div className="notice notice-success" role="status"><Check size={16} /> {notice}</div>}

      {role === 'teacher' && formOpen && (
        <ExerciseEditor
          exercise={editingExercise}
          key={editingExercise?.id ?? 'new-exercise'}
          saving={saving}
          onCancel={closeForm}
          onSubmit={(event) => void saveExercise(event)}
        />
      )}

      {loading ? (
        <div className="table-loading" role="status"><span className="loading-spinner" /> Loading exercises…</div>
      ) : selectedExercises.length === 0 ? (
        <div className="empty-state">
          <FileCode2 size={25} />
          <strong>No coding exercises yet</strong>
          <span>
            {role === 'teacher'
              ? 'Create an exercise and publish it when it is ready for students.'
              : 'Published exercises for this course will appear here.'}
          </span>
        </div>
      ) : (
        <div className="coding-exercise-list">
          {selectedExercises.map((exercise) => {
            const exerciseSubmissions = submissionsByExercise.get(exercise.id) ?? []
            return role === 'teacher'
              ? (
                <TeacherExerciseCard
                  exercise={exercise}
                  key={exercise.id}
                  onEdit={() => editExercise(exercise)}
                  onReviewed={refresh}
                  submissions={exerciseSubmissions}
                />
              )
              : (
                <StudentExerciseCard
                  exercise={exercise}
                  key={exercise.id}
                  onChanged={refresh}
                  studentId={profile.id}
                  submission={exerciseSubmissions[0] ?? null}
                />
              )
          })}
        </div>
      )}
    </section>
  )
}

function ExerciseEditor({
  exercise,
  saving,
  onCancel,
  onSubmit,
}: {
  exercise: CodingExercise | null
  saving: boolean
  onCancel: () => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
}) {
  const [dueAt, setDueAt] = useState(toLocalDateTime(exercise?.due_at ?? null))
  const [lateUntil, setLateUntil] = useState(toLocalDateTime(exercise?.late_until ?? null))
  const [allowLate, setAllowLate] = useState(exercise?.allow_late_submission ?? false)
  return (
    <form className="dashboard-form coding-exercise-editor" onSubmit={onSubmit}>
      <div className="dashboard-form-heading">
        <strong>{exercise?.id ? 'Edit coding exercise' : 'Create coding exercise'}</strong>
        <span>Exercise content is visible only to students enrolled in this course after publication.</span>
      </div>
      <label>
        Title
        <input defaultValue={exercise?.title ?? ''} maxLength={160} name="title" required />
      </label>
      <label>
        Language
        <select defaultValue={exercise?.language ?? 'javascript'} name="language">
          <option value="javascript">JavaScript</option>
          <option value="typescript">TypeScript</option>
          <option value="python">Python</option>
          <option value="dart">Dart</option>
          <option value="kotlin">Kotlin</option>
          <option value="swift">Swift</option>
        </select>
      </label>
      <label className="dashboard-form-wide">
        Prompt
        <textarea defaultValue={exercise?.prompt ?? ''} maxLength={20000} name="prompt" required rows={4} />
      </label>
      <label className="dashboard-form-wide">
        Instructions and rubric
        <textarea defaultValue={exercise?.instructions ?? ''} maxLength={20000} name="instructions" rows={3} />
      </label>
      <label className="dashboard-form-wide">
        Starter code
        <textarea
          className="coding-editor-textarea"
          defaultValue={exercise?.starter_code ?? ''}
          maxLength={100000}
          name="starterCode"
          rows={8}
          spellCheck={false}
        />
      </label>
      <label>
        Due date and time
        <input
          name="dueAt"
          onChange={(event) => setDueAt(event.target.value)}
          type="datetime-local"
          value={dueAt}
        />
      </label>
      <label>
        Total marks
        <input
          defaultValue={exercise?.max_marks ?? 100}
          min="0.01"
          name="maxMarks"
          required
          step="0.01"
          type="number"
        />
      </label>
      <label className="dashboard-checkbox">
        <input
          checked={allowLate}
          onChange={(event) => setAllowLate(event.target.checked)}
          name="allowLate"
          type="checkbox"
        />
        Allow late submissions
      </label>
      {allowLate && (
        <label>
          Late submission cutoff (optional)
          <input
            min={dueAt || undefined}
            name="lateUntil"
            onChange={(event) => setLateUntil(event.target.value)}
            type="datetime-local"
            value={lateUntil}
          />
        </label>
      )}
      <label>
        Publication status
        <select defaultValue={exercise?.status ?? 'draft'} name="status">
          <option value="draft">Draft</option>
          <option value="published">Published</option>
          <option value="closed">Closed</option>
        </select>
      </label>
      <div className="dashboard-form-actions">
        <button className="dashboard-secondary-button" onClick={onCancel} type="button">Cancel</button>
        <button className="dashboard-primary-button" disabled={saving} type="submit">
          <Check size={15} /> {saving ? 'Saving…' : 'Save exercise'}
        </button>
      </div>
    </form>
  )
}

function CodeRunnerPanel({
  exercise,
  sourceCode,
  buttonLabel = 'Run code',
}: {
  exercise: CodingExercise
  sourceCode: string
  buttonLabel?: string
}) {
  const [stdin, setStdin] = useState('')
  const [result, setResult] = useState<CodingExecutionResult | null>(null)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState('')

  async function runCode() {
    setRunning(true)
    setError('')
    setResult(null)
    try {
      setResult(await executeCodingExercise({
        exerciseId: exercise.id,
        code: sourceCode,
        stdin,
      }))
    } catch (runError) {
      setError(runError instanceof Error ? runError.message : 'Could not run this code.')
    } finally {
      setRunning(false)
    }
  }

  return (
    <section className="coding-runner-panel" aria-label="Code runner">
      <label>
        Standard input (optional)
        <textarea
          maxLength={4096}
          onChange={(event) => setStdin(event.target.value)}
          placeholder="Input passed to your program"
          rows={2}
          value={stdin}
        />
      </label>
      <button
        className="dashboard-secondary-button"
        disabled={running || !sourceCode.trim()}
        onClick={() => void runCode()}
        type="button"
      >
        <Play size={14} /> {running ? 'Running…' : buttonLabel}
      </button>
      {error && <div className="notice notice-error" role="alert"><AlertCircle size={15} /> {error}</div>}
      {result && (
        <div className="coding-runner-result" aria-live="polite">
          <span>{result.language} {result.version}</span>
          {result.compile && (
            <div>
              <strong>Compile {result.compile.status ?? (result.compile.code === 0 ? 'completed' : 'failed')}</strong>
              {result.compile.output && <pre>{result.compile.output}</pre>}
              {result.compile.message && <p>{result.compile.message}</p>}
            </div>
          )}
          {result.run && (
            <div>
              <strong>
                Run {result.run.status ?? (result.run.code === 0 ? 'completed' : 'finished')}
                {result.run.code !== null ? ` · exit ${result.run.code}` : ''}
                {result.run.signal ? ` · ${result.run.signal}` : ''}
              </strong>
              <pre>{result.run.output || 'No output.'}</pre>
              {result.run.message && <p>{result.run.message}</p>}
            </div>
          )}
        </div>
      )}
    </section>
  )
}

function StudentExerciseCard({
  exercise,
  submission,
  studentId,
  onChanged,
}: {
  exercise: CodingExercise
  submission: CodingExerciseSubmission | null
  studentId: string
  onChanged: () => void
}) {
  const [sourceCode, setSourceCode] = useState(submission?.source_code ?? exercise.starter_code)
  const [notes, setNotes] = useState(submission?.notes ?? '')
  const [submissionId, setSubmissionId] = useState(submission?.id ?? null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const editable = !submission || submission.status === 'draft' || submission.status === 'returned'
  async function saveDraft() {
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const id = await saveCodingSubmissionDraft({
        submissionId,
        exerciseId: exercise.id,
        studentId,
        sourceCode,
        notes,
      })
      setSubmissionId(id)
      setNotice('Draft saved.')
      onChanged()
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save your draft.')
    } finally {
      setSaving(false)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const id = submissionId ?? await saveCodingSubmissionDraft({
        submissionId: null,
        exerciseId: exercise.id,
        studentId,
        sourceCode,
        notes,
      })
      setSubmissionId(id)
      await submitCodingExercise({ submissionId: id, studentId, sourceCode, notes })
      setNotice('Your code was submitted for instructor review.')
      onChanged()
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Could not submit your code.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <article className="coding-exercise-card">
      <div className="coding-exercise-card-heading">
        <div>
          <span className="coding-language-pill">{exercise.language}</span>
          <h3>{exercise.title}</h3>
        </div>
        <span className={`status-pill status-${submission?.status ?? exercise.status}`}>
          {submission?.status ?? exercise.status}
        </span>
      </div>
      <p className="coding-exercise-prompt">{exercise.prompt}</p>
      {exercise.instructions && <p className="coding-exercise-instructions">{exercise.instructions}</p>}
      <div className="coding-exercise-meta">
        <span>Due {formatDate(exercise.due_at)}</span>
        <span>{exercise.max_marks} marks</span>
        {submission?.is_late && <span className="status-pill status-rejected">Late by {submission.late_by_minutes} min</span>}
        {submission?.status === 'graded' && submission.marks !== null && (
          <span className="status-pill status-approved">{submission.marks} / {exercise.max_marks}</span>
        )}
      </div>
      {submission?.feedback && (
        <div className="coding-feedback">
          <strong>Instructor feedback</strong>
          <p>{submission.feedback}</p>
        </div>
      )}
      <form className="coding-submission-form" onSubmit={(event) => void submit(event)}>
        <label>
          Your solution
          <textarea
            className="coding-editor-textarea"
            disabled={!editable}
            onChange={(event) => setSourceCode(event.target.value)}
            rows={12}
            spellCheck={false}
            value={sourceCode}
          />
        </label>
        <CodeRunnerPanel exercise={exercise} sourceCode={sourceCode} />
        <label>
          Notes for your instructor
          <textarea
            disabled={!editable}
            onChange={(event) => setNotes(event.target.value)}
            rows={2}
            value={notes}
          />
        </label>
        <p className="coding-safety-note">
          <ShieldCheck size={15} /> Code runs in the institute's isolated runner and is not stored by the runner. Daily limits apply; deadlines are enforced by the server.
        </p>
        {error && <div className="notice notice-error" role="alert"><AlertCircle size={15} /> {error}</div>}
        {notice && <div className="notice notice-success" role="status"><Check size={15} /> {notice}</div>}
        {editable && (
          <div className="dashboard-form-actions">
            <button
              className="dashboard-secondary-button"
              disabled={saving}
              onClick={() => void saveDraft()}
              type="button"
            >
              <Check size={15} /> Save draft
            </button>
            <button
              className="dashboard-primary-button"
              disabled={saving || !sourceCode.trim()}
              type="submit"
            >
              <Send size={15} /> {saving ? 'Submitting…' : 'Submit for review'}
            </button>
          </div>
        )}
      </form>
    </article>
  )
}

function TeacherExerciseCard({
  exercise,
  submissions,
  onEdit,
  onReviewed,
}: {
  exercise: CodingExercise
  submissions: CodingExerciseSubmission[]
  onEdit: () => void
  onReviewed: () => void
}) {
  const awaitingReview = submissions.filter(
    (submission) => submission.status === 'submitted',
  ).length
  return (
    <article className="coding-exercise-card">
      <div className="coding-exercise-card-heading">
        <div>
          <span className="coding-language-pill">{exercise.language}</span>
          <h3>{exercise.title}</h3>
        </div>
        <span className={`status-pill status-${exercise.status}`}>{exercise.status}</span>
      </div>
      <p className="coding-exercise-prompt">{exercise.prompt}</p>
      <div className="coding-exercise-meta">
        <span>Due {formatDate(exercise.due_at)}</span>
        <span>{exercise.max_marks} marks</span>
        <span>{submissions.length} submissions</span>
        <span>{awaitingReview} awaiting review</span>
      </div>
      <CodeRunnerPanel
        buttonLabel="Run starter code"
        exercise={exercise}
        sourceCode={exercise.starter_code}
      />
      <button className="small-action" onClick={onEdit} type="button">
        <Pencil size={14} /> Edit exercise
      </button>
      <details className="coding-review-list">
        <summary>Review student code ({submissions.length})</summary>
        {submissions.length ? (
          <div className="coding-review-cards">
            {submissions.map((submission) => (
              <TeacherSubmissionCard
                exercise={exercise}
                key={submission.id}
                onReviewed={onReviewed}
                submission={submission}
              />
            ))}
          </div>
        ) : (
          <p>No student submissions yet.</p>
        )}
      </details>
    </article>
  )
}

function TeacherSubmissionCard({
  exercise,
  submission,
  onReviewed,
}: {
  exercise: CodingExercise
  submission: CodingExerciseSubmission
  onReviewed: () => void
}) {
  const [marks, setMarks] = useState(
    submission.marks === null ? '' : String(submission.marks),
  )
  const [feedback, setFeedback] = useState(submission.feedback ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const editable = submission.status === 'submitted'
    || submission.status === 'returned'
    || submission.status === 'graded'

  async function review(status: 'graded' | 'returned') {
    setSaving(true)
    setError('')
    try {
      await reviewCodingExerciseSubmission({
        submissionId: submission.id,
        status,
        marks: status === 'graded' ? Number(marks) : null,
        feedback,
      })
      onReviewed()
    } catch (reviewError) {
      setError(reviewError instanceof Error ? reviewError.message : 'Could not save the review.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <article className="coding-review-card">
      <div className="coding-review-heading">
        <div>
          <strong>{submission.student?.full_name ?? 'Student'}</strong>
          <span>
            {submission.student?.unique_code ?? submission.student?.email ?? '—'}
            {' · '}Attempt {submission.attempt_number}
          </span>
        </div>
        <span className={`status-pill status-${submission.status}`}>{submission.status}</span>
      </div>
      <div className="coding-exercise-meta">
        <span>{submission.submitted_at ? formatDate(submission.submitted_at) : 'Draft'}</span>
        {submission.is_late && <span className="status-pill status-rejected">Late by {submission.late_by_minutes} min</span>}
      </div>
      <label>
        Submitted code
        <textarea
          className="coding-editor-textarea"
          readOnly
          rows={10}
          spellCheck={false}
          value={submission.source_code}
        />
      </label>
      {submission.notes && <p className="coding-exercise-instructions">{submission.notes}</p>}
      {editable && (
        <div className="coding-review-fields">
          <label>
            Marks (out of {exercise.max_marks})
            <input
              max={exercise.max_marks}
              min="0"
              onChange={(event) => setMarks(event.target.value)}
              step="0.01"
              type="number"
              value={marks}
            />
          </label>
          <label>
            Feedback
            <textarea onChange={(event) => setFeedback(event.target.value)} rows={2} value={feedback} />
          </label>
        </div>
      )}
      {error && <div className="notice notice-error" role="alert"><AlertCircle size={15} /> {error}</div>}
      {editable && (
        <div className="dashboard-form-actions">
          <button
            className="dashboard-secondary-button"
            disabled={saving}
            onClick={() => void review('returned')}
            type="button"
          >
            <RotateCcw size={15} /> Return for revision
          </button>
          <button
            className="dashboard-primary-button"
            disabled={saving || marks === ''}
            onClick={() => void review('graded')}
            type="button"
          >
            <Check size={15} /> {saving ? 'Saving…' : 'Save grade'}
          </button>
        </div>
      )}
    </article>
  )
}
