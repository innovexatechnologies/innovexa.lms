import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  ClipboardCheck,
  Clock3,
  FileText,
  FolderKanban,
  Plus,
  Send,
  ShieldCheck,
} from 'lucide-react'
import type { PortalRole, UserProfile } from '../lib/supabase'
import {
  calculateBatchResults,
  createAssessment,
  createAssessmentQuestions,
  createSubmissionSignedUrl,
  deleteAssessment,
  gradeSubmission,
  loadAssessmentAudit,
  loadAssessmentBatches,
  loadAssessmentQuestions,
  loadAssessments,
  loadAttempt,
  loadBatchPublishSummary,
  loadBatchResults,
  loadBatchWeights,
  loadCrossCourseGradebook,
  loadSubmissions,
  publishBatchResults,
  saveAssessmentAnswer,
  saveBatchWeights,
  startAssessmentAttempt,
  submitAssessmentAttempt,
  submitFileAssessment,
  type AssessmentBatch,
  type AssessmentMode,
  type AssessmentQuestion,
  type AssessmentQuestionDraft,
  type AssessmentRecord,
  type AssessmentSubmission,
  type AssessmentType,
  type BatchResult,
  type CrossCourseGradebookResult,
  type BatchWeights,
} from '../services/assessmentService'

export type AssessmentSection = 'assignments' | 'projects' | 'quizzes' | 'tests' | 'results'

interface AssessmentModuleProps {
  role: PortalRole
  profile: UserProfile
  section: AssessmentSection
}

function typeForSection(section: AssessmentSection): AssessmentType | null {
  if (section === 'assignments') return 'assignment'
  if (section === 'projects') return 'project'
  if (section === 'quizzes') return 'quiz'
  if (section === 'tests') return 'test'
  return null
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

function displayName(student: AssessmentSubmission['student']) {
  if (!student) return 'Student'
  return student.unique_code
    ? `${student.full_name} · ${student.unique_code}`
    : student.full_name
}

export function AssessmentModule({ role, profile, section }: AssessmentModuleProps) {
  const [batches, setBatches] = useState<AssessmentBatch[]>([])
  const [selectedBatchId, setSelectedBatchId] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setError('')
      try {
        const next = await loadAssessmentBatches(role, profile.id)
        if (!active) return
        setBatches(next)
      } catch (loadError) {
        if (active) {
          setError(loadError instanceof Error ? loadError.message : 'Could not load batches.')
        }
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [role, profile.id, section])

  const selectedBatch = batches.find((batch) => batch.id === selectedBatchId)
  if (loading) {
    return <div className="table-loading"><span className="loading-spinner" /> Loading batches…</div>
  }
  if (error) {
    return <div className="notice notice-error" role="alert"><AlertCircle size={16} /> {error}</div>
  }
  if (!batches.length && section !== 'results') {
    return (
      <div className="empty-state">
        <FolderKanban size={25} />
        <strong>No assigned batches available</strong>
        <span>
          {role === 'student'
            ? 'Approved course enrollments will appear here.'
            : 'An administrator must assign a course before assessments can be managed.'}
        </span>
      </div>
    )
  }

  if (section === 'results' && !selectedBatch) {
    return (
      <section className="assessment-results-overview">
        <CrossCourseGradebookPanel role={role} />
        {batches.length > 0 && (
          <section className="assessment-batch-selector">
            <div className="assessment-batch-heading">
              <div>
                <h2>Per-course results</h2>
                <p>Select a course to calculate, publish, or review its detailed results.</p>
              </div>
              <span>{batches.length} {batches.length === 1 ? 'course' : 'courses'}</span>
            </div>
            <div className="assessment-batch-grid">
              {batches.map((batch) => (
                <button
                  className="assessment-batch-card"
                  key={batch.id}
                  onClick={() => setSelectedBatchId(batch.id)}
                  type="button"
                >
                  <span className="assessment-batch-icon"><FolderKanban size={20} /></span>
                  <span className="assessment-batch-category">{batch.category}</span>
                  <strong>{batch.title}</strong>
                  <span>{batch.pendingCount} pending items</span>
                  <span className="assessment-batch-open">Open course <ArrowRight size={15} /></span>
                </button>
              ))}
            </div>
          </section>
        )}
      </section>
    )
  }

  if (!selectedBatch) {
    return (
      <section className="assessment-batch-selector">
        <div className="assessment-batch-heading">
          <div>
            <h2>Choose a batch</h2>
            <p>Select one course/batch to view only its assessments and records.</p>
          </div>
          <span>{batches.length} {batches.length === 1 ? 'batch' : 'batches'}</span>
        </div>
        <div className="assessment-batch-grid">
          {batches.map((batch) => (
            <button
              className="assessment-batch-card"
              key={batch.id}
              onClick={() => setSelectedBatchId(batch.id)}
              type="button"
            >
              <span className="assessment-batch-icon"><FolderKanban size={20} /></span>
              <span className="assessment-batch-category">{batch.category}</span>
              <strong>{batch.title}</strong>
              <span>{batch.pendingCount} pending items</span>
              <span className="assessment-batch-open">Open batch <ArrowRight size={15} /></span>
            </button>
          ))}
        </div>
      </section>
    )
  }

  return (
    <section className="assessment-module">
      <div className="assessment-batch-bar">
        <button
          className="dashboard-text-link"
          onClick={() => setSelectedBatchId('')}
          type="button"
        >
          <ArrowLeft size={15} /> All batches
        </button>
        <div>
          <span>Course / batch</span>
          <strong>{selectedBatch.title}</strong>
        </div>
        <span className="assessment-batch-badge">{selectedBatch.category}</span>
      </div>
      <AssessmentModuleContent
        profile={profile}
        role={role}
        section={section}
        batchId={selectedBatch.id}
      />
    </section>
  )
}

interface CrossCourseStudentSummary {
  studentId: string
  studentName: string
  uniqueCode: string | null
  publishedCount: number
  unpublishedCount: number
  missingCreditCount: number
  credits: number
  weightedPercentage: number
  results: CrossCourseGradebookResult[]
}

function summarizeCrossCourseResults(
  results: CrossCourseGradebookResult[],
): CrossCourseStudentSummary[] {
  const summaries = new Map<string, CrossCourseStudentSummary>()
  for (const result of results) {
    let summary = summaries.get(result.student_id)
    if (!summary) {
      summary = {
        studentId: result.student_id,
        studentName: result.student?.full_name ?? 'Student',
        uniqueCode: result.student?.unique_code ?? null,
        publishedCount: 0,
        unpublishedCount: 0,
        missingCreditCount: 0,
        credits: 0,
        weightedPercentage: 0,
        results: [],
      }
      summaries.set(result.student_id, summary)
    }
    summary.results.push(result)
    if (!result.published) {
      summary.unpublishedCount += 1
    } else if (!result.course?.credit_hours || result.course.credit_hours <= 0) {
      summary.publishedCount += 1
      summary.missingCreditCount += 1
    } else {
      summary.publishedCount += 1
      summary.credits += result.course.credit_hours
      summary.weightedPercentage += result.final_percentage * result.course.credit_hours
    }
  }
  return [...summaries.values()]
}

function CrossCourseGradebookPanel({ role }: { role: PortalRole }) {
  const [results, setResults] = useState<CrossCourseGradebookResult[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    void loadCrossCourseGradebook()
      .then((nextResults) => {
        if (active) setResults(nextResults)
      })
      .catch((loadError: unknown) => {
        if (active) {
          setError(loadError instanceof Error
            ? loadError.message
            : 'Could not load the cross-course gradebook.')
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const summaries = summarizeCrossCourseResults(results)
  const allPublishedHaveCredits = summaries.every((summary) => summary.missingCreditCount === 0)

  return (
    <section className="assessment-results-panel">
      <div className="dashboard-form-heading">
        <strong>Cross-course gradebook</strong>
        <span>
          Overall averages use course credit hours and published course results only.
          Unpublished results are not included.
        </span>
      </div>
      {error ? (
        <div className="notice notice-error" role="alert">{error}</div>
      ) : loading ? (
        <div className="table-loading" role="status">
          <span className="loading-spinner" /> Loading cross-course results…
        </div>
      ) : summaries.length === 0 ? (
        <div className="empty-state">
          <ClipboardCheck size={25} />
          <strong>No course results available</strong>
          <span>Cross-course results appear after course results are calculated and published.</span>
        </div>
      ) : (
        <>
          {!allPublishedHaveCredits && (
            <div className="notice notice-error" role="status">
              Overall averages are unavailable for students with published results in courses
              whose credit hours are not configured. An administrator must set the official
              course credits.
            </div>
          )}
          <div className="responsive-table-wrap">
            <table className="dashboard-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Published courses</th>
                  <th>Credit hours</th>
                  <th>Credit-weighted average</th>
                  <th>Unpublished results</th>
                </tr>
              </thead>
              <tbody>
                {summaries.map((summary) => (
                  <tr key={summary.studentId}>
                    <td>
                      {summary.studentName}
                      {summary.uniqueCode ? ` · ${summary.uniqueCode}` : ''}
                    </td>
                    <td>{summary.publishedCount}</td>
                    <td>
                      {summary.missingCreditCount > 0
                        ? 'Incomplete'
                        : summary.credits.toFixed(2)}
                    </td>
                    <td>
                      {summary.missingCreditCount > 0
                        ? 'Unavailable — configure credits'
                        : summary.publishedCount > 0
                          ? `${(summary.weightedPercentage / summary.credits).toFixed(2)}%`
                          : 'No published results'}
                    </td>
                    <td>{summary.unpublishedCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="responsive-table-wrap">
            <table className="dashboard-table">
              <thead>
                <tr>
                  {role !== 'student' && <th>Student</th>}
                  <th>Course</th>
                  <th>Credit hours</th>
                  <th>Course result</th>
                  <th>Grade</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {summaries.flatMap((summary) => summary.results.map((result) => (
                  <tr key={result.id}>
                    {role !== 'student' && (
                      <td>
                        {summary.studentName}
                        {summary.uniqueCode ? ` · ${summary.uniqueCode}` : ''}
                      </td>
                    )}
                    <td>{result.course?.title ?? 'Course unavailable'}</td>
                    <td>{result.course?.credit_hours ?? 'Not configured'}</td>
                    <td>{result.final_percentage.toFixed(2)}%</td>
                    <td>{result.grade ?? 'Ungraded'}</td>
                    <td>
                      <span className={`status-pill status-${result.published ? 'published' : 'draft'}`}>
                        {result.published ? 'Published' : 'Draft / Unpublished'}
                      </span>
                    </td>
                  </tr>
                )))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}

function AssessmentModuleContent({
  role,
  profile,
  section,
  batchId,
}: {
  role: PortalRole
  profile: UserProfile
  section: AssessmentSection
  batchId: string
}) {
  if (section === 'results') {
    return <ResultsPanel batchId={batchId} profile={profile} role={role} />
  }
  return (
    <AssessmentListPanel
      batchId={batchId}
      profile={profile}
      role={role}
      section={section}
    />
  )
}

function AssessmentListPanel({
  role,
  profile,
  section,
  batchId,
}: {
  role: PortalRole
  profile: UserProfile
  section: Exclude<AssessmentSection, 'results'>
  batchId: string
}) {
  const type = typeForSection(section)
  const [assessments, setAssessments] = useState<AssessmentRecord[]>([])
  const [submissions, setSubmissions] = useState<AssessmentSubmission[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)

  const refresh = useCallback(() => setRefreshKey((value) => value + 1), [])

  useEffect(() => {
    let active = true
    async function load() {
      if (!type) return
      setLoading(true)
      setError('')
      try {
        const [assessmentRows, submissionRows] = await Promise.all([
          loadAssessments(batchId, type),
          loadSubmissions(batchId),
        ])
        if (!active) return
        setAssessments(assessmentRows)
        setSubmissions(submissionRows.filter((submission) =>
          assessmentRows.some((assessment) => assessment.id === submission.assessment_id),
        ))
      } catch (loadError) {
        if (active) {
          setError(loadError instanceof Error ? loadError.message : 'Could not load assessments.')
        }
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [batchId, refreshKey, type])

  if (loading) {
    return <div className="table-loading"><span className="loading-spinner" /> Loading {section}…</div>
  }
  if (error) {
    return <div className="notice notice-error" role="alert"><AlertCircle size={16} /> {error}</div>
  }

  return (
    <div className="assessment-panel">
      {role === 'teacher' && type && (
        <AssessmentCreator
          batchId={batchId}
          createdBy={profile.id}
          type={type}
          onCreated={refresh}
        />
      )}
      {role === 'admin' && (
        <AdminAssessmentAudit batchId={batchId} />
      )}
      {role === 'student' ? (
        <StudentAssessmentList
          assessments={assessments}
          batchId={batchId}
          profile={profile}
          submissions={submissions}
          onChanged={refresh}
        />
      ) : (
        <SubmissionReviewList
          assessments={assessments}
          role={role}
          submissions={submissions}
          onChanged={refresh}
        />
      )}
    </div>
  )
}

function AssessmentCreator({
  batchId,
  createdBy,
  type,
  onCreated,
}: {
  batchId: string
  createdBy: string
  type: AssessmentType
  onCreated: () => void
}) {
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [mode, setMode] = useState<AssessmentMode>(type === 'quiz' ? 'online' : 'file')
  const [dueAt, setDueAt] = useState('')
  const [duration, setDuration] = useState(type === 'quiz' ? '30' : '')
  const [allowLate, setAllowLate] = useState(false)
  const [lateUntil, setLateUntil] = useState('')
  const [strictDeadline, setStrictDeadline] = useState(true)
  const [allowReattempt, setAllowReattempt] = useState(false)
  const [totalMarks, setTotalMarks] = useState('100')
  const [passingMarks, setPassingMarks] = useState('50')
  const [questions, setQuestions] = useState<QuestionDraft[]>([initialQuestion()])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const online = mode === 'online'

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!title.trim()) {
      setError('Enter an assessment title.')
      return
    }
    const marks = Number(totalMarks)
    const passing = Number(passingMarks)
    if (!Number.isFinite(marks) || marks <= 0 || passing < 0 || passing > marks) {
      setError('Review total and passing marks.')
      return
    }
    if (online && !duration) {
      setError('Online assessments require a duration.')
      return
    }
    if (allowLate && lateUntil && dueAt && new Date(lateUntil) <= new Date(dueAt)) {
      setError('The late deadline must be later than the due date.')
      return
    }

    setSaving(true)
    setError('')
    setNotice('')
    let assessmentId = ''
    let cleanupFailure = ''
    try {
      assessmentId = await createAssessment({
        batchId,
        type,
        mode,
        title: title.trim(),
        description: description.trim(),
        dueAt: dueAt ? new Date(dueAt).toISOString() : null,
        durationMins: online ? Number(duration) : null,
        allowLate,
        lateUntil: allowLate && lateUntil ? new Date(lateUntil).toISOString() : null,
        strictDeadline,
        allowReattempt,
        totalMarks: marks,
        passingMarks: passing,
        createdBy,
      })
      if (online) {
        const parsed = questions.map((question) => {
          const options = question.optionsText.split(/\r?\n/)
            .map((option) => option.trim())
            .filter(Boolean)
          if (!question.prompt.trim() || !question.correctOption.trim() || Number(question.points) <= 0) {
            throw new Error('Complete every question, answer, and point value.')
          }
          if (question.type === 'mcq' && (
            options.length < 2 ||
            !options.includes(question.correctOption.trim())
          )) {
            throw new Error('MCQ options must include the correct answer.')
          }
          return {
            type: question.type,
            prompt: question.prompt.trim(),
            options: question.type === 'mcq' ? options : question.type === 'true_false' ? ['True', 'False'] : [],
            correctOption: question.correctOption.trim(),
            points: Number(question.points),
          } satisfies AssessmentQuestionDraft
        })
        if (!parsed.length) throw new Error('Add at least one question.')
        await createAssessmentQuestions(assessmentId, parsed)
      }
      setTitle('')
      setDescription('')
      setDueAt('')
      setQuestions([initialQuestion()])
      setNotice('Assessment published.')
      onCreated()
    } catch (createError) {
      if (assessmentId) {
        try {
          await deleteAssessment(assessmentId)
        } catch (cleanupError) {
          cleanupFailure = cleanupError instanceof Error
            ? cleanupError.message
            : 'Could not remove the incomplete assessment.'
        }
      }
      const message = createError instanceof Error
        ? createError.message
        : 'Could not publish the assessment.'
      setError(cleanupFailure ? `${message} Cleanup failed: ${cleanupFailure}` : message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="dashboard-form assessment-creator" onSubmit={(event) => void create(event)}>
      <div className="dashboard-form-heading">
        <strong>Create {type}</strong>
        <span>Published to approved students in this batch.</span>
      </div>
      {error && <div className="notice notice-error" role="alert"><AlertCircle size={16} /> {error}</div>}
      {notice && <div className="notice notice-success" role="status"><Check size={16} /> {notice}</div>}
      <label>
        Title
        <input maxLength={160} onChange={(event) => setTitle(event.target.value)} required value={title} />
      </label>
      <label>
        Submission mode
        <select
          disabled={type === 'quiz'}
          onChange={(event) => setMode(event.target.value as AssessmentMode)}
          value={mode}
        >
          <option value="file">PDF/file submission</option>
          {type !== 'assignment' && type !== 'project' && <option value="online">Online timed assessment</option>}
        </select>
      </label>
      <label className="dashboard-form-wide">
        Description
        <textarea maxLength={10000} onChange={(event) => setDescription(event.target.value)} rows={3} value={description} />
      </label>
      <label>
        Due date and time
        <input onChange={(event) => setDueAt(event.target.value)} type="datetime-local" value={dueAt} />
      </label>
      {online && (
        <label>
          Duration (minutes)
          <input min="1" onChange={(event) => setDuration(event.target.value)} required type="number" value={duration} />
        </label>
      )}
      <label>
        Total marks
        <input min="0.01" onChange={(event) => setTotalMarks(event.target.value)} required type="number" value={totalMarks} />
      </label>
      <label>
        Passing marks
        <input min="0" onChange={(event) => setPassingMarks(event.target.value)} required type="number" value={passingMarks} />
      </label>
      <label>
        Late submissions
        <select onChange={(event) => setAllowLate(event.target.value === 'yes')} value={allowLate ? 'yes' : 'no'}>
          <option value="no">Not allowed</option>
          <option value="yes">Allow within grace window</option>
        </select>
      </label>
      {allowLate && (
        <label>
          Late until
          <input onChange={(event) => setLateUntil(event.target.value)} type="datetime-local" value={lateUntil} />
        </label>
      )}
      <label>
        Deadline lock
        <select onChange={(event) => setStrictDeadline(event.target.value === 'yes')} value={strictDeadline ? 'yes' : 'no'}>
          <option value="yes">Strict lock</option>
          <option value="no">Allow grace window</option>
        </select>
      </label>
      <label>
        Re-attempt
        <select onChange={(event) => setAllowReattempt(event.target.value === 'yes')} value={allowReattempt ? 'yes' : 'no'}>
          <option value="no">Not allowed</option>
          <option value="yes">Allow a new attempt</option>
        </select>
      </label>
      {online && (
        <div className="assessment-question-builder dashboard-form-wide">
          <div className="dashboard-form-heading">
            <strong>Questions</strong>
            <span>Correct answers are never sent to students.</span>
          </div>
          {questions.map((question, index) => (
            <div className="assessment-question-draft" key={index}>
              <label>
                Type
                <select
                  onChange={(event) => updateQuestion(index, {
                    type: event.target.value as QuestionDraft['type'],
                  })}
                  value={question.type}
                >
                  <option value="mcq">MCQ</option>
                  <option value="true_false">True / False</option>
                  <option value="short_answer">Short answer</option>
                </select>
              </label>
              <label>
                Prompt
                <input
                  onChange={(event) => updateQuestion(index, { prompt: event.target.value })}
                  required
                  value={question.prompt}
                />
              </label>
              {question.type === 'mcq' && (
                <label>
                  Options (one per line)
                  <textarea
                    onChange={(event) => updateQuestion(index, { optionsText: event.target.value })}
                    required
                    rows={3}
                    value={question.optionsText}
                  />
                </label>
              )}
              <label>
                Correct answer
                <input
                  onChange={(event) => updateQuestion(index, { correctOption: event.target.value })}
                  required
                  value={question.correctOption}
                />
              </label>
              <label>
                Points
                <input
                  min="0.01"
                  onChange={(event) => updateQuestion(index, { points: event.target.value })}
                  required
                  type="number"
                  value={question.points}
                />
              </label>
            </div>
          ))}
          <button
            className="dashboard-secondary-button"
            onClick={() => setQuestions((current) => [...current, initialQuestion()])}
            type="button"
          >
            <Plus size={15} /> Add question
          </button>
        </div>
      )}
      <button className="dashboard-primary-button" disabled={saving} type="submit">
        {saving ? 'Publishing…' : 'Publish assessment'}
      </button>
    </form>
  )

  function updateQuestion(index: number, patch: Partial<QuestionDraft>) {
    setQuestions((current) => current.map((question, itemIndex) =>
      itemIndex === index ? { ...question, ...patch } : question,
    ))
  }
}

type QuestionDraft = {
  type: AssessmentQuestionDraft['type']
  prompt: string
  optionsText: string
  correctOption: string
  points: string
}

function initialQuestion(): QuestionDraft {
  return {
    type: 'mcq',
    prompt: '',
    optionsText: '',
    correctOption: '',
    points: '1',
  }
}

function StudentAssessmentList({
  assessments,
  batchId,
  profile,
  submissions,
  onChanged,
}: {
  assessments: AssessmentRecord[]
  batchId: string
  profile: UserProfile
  submissions: AssessmentSubmission[]
  onChanged: () => void
}) {
  if (!assessments.length) {
    return (
      <div className="empty-state">
        <ClipboardCheck size={25} />
        <strong>No published assessments</strong>
        <span>Published items for this batch will appear here.</span>
      </div>
    )
  }
  return (
    <div className="assessment-card-grid">
      {assessments.map((assessment) => {
        const submission = submissions
          .filter((item) => item.assessment_id === assessment.id)
          .sort((left, right) => right.attempt_number - left.attempt_number)[0]
        return assessment.mode === 'file' ? (
          <FileAssessmentCard
            assessment={assessment}
            batchId={batchId}
            key={assessment.id}
            profile={profile}
            submission={submission}
            onChanged={onChanged}
          />
        ) : (
          <OnlineAssessmentCard
            assessment={assessment}
            key={assessment.id}
            submission={submission}
            onChanged={onChanged}
          />
        )
      })}
    </div>
  )
}

function FileAssessmentCard({
  assessment,
  batchId,
  profile,
  submission,
  onChanged,
}: {
  assessment: AssessmentRecord
  batchId: string
  profile: UserProfile
  submission?: AssessmentSubmission
  onChanged: () => void
}) {
  const [file, setFile] = useState<File | null>(null)
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const canSubmit = !submission || submission.status === 'returned'

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!file) {
      setError('Choose a PDF/file to submit.')
      return
    }
    setSaving(true)
    setError('')
    try {
      await submitFileAssessment({
        assessmentId: assessment.id,
        batchId,
        studentId: profile.id,
        file,
        textResponse: text,
      })
      setFile(null)
      setText('')
      onChanged()
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Could not submit.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <article className="assessment-card">
      <span className="assessment-card-type">{assessment.type}</span>
      <h3>{assessment.title}</h3>
      <p>{assessment.description || 'No description provided.'}</p>
      <div className="assessment-card-meta">
        <span><Clock3 size={14} /> {formatDate(assessment.due_at)}</span>
        <span>{assessment.total_marks} marks</span>
        {submission?.is_late && <span>Late by {submission.late_by_minutes} minutes</span>}
      </div>
      {submission && (
        <div className={`status-pill status-${submission.status}`}>{submission.status}</div>
      )}
      {error && <div className="notice notice-error" role="alert">{error}</div>}
      {canSubmit ? (
        <form className="assessment-submit-form" onSubmit={(event) => void submit(event)}>
          <label>
            Response notes
            <textarea maxLength={10000} onChange={(event) => setText(event.target.value)} rows={2} value={text} />
          </label>
          <label>
            PDF/file
            <input
              accept=".pdf,.doc,.docx,.ppt,.pptx,.txt,.zip,.json"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              required
              type="file"
            />
          </label>
          <button className="dashboard-primary-button" disabled={saving} type="submit">
            {saving ? 'Submitting…' : 'Submit work'}
          </button>
        </form>
      ) : (
        <p className="assessment-locked">Submitted and awaiting review or grading.</p>
      )}
    </article>
  )
}

function OnlineAssessmentCard({
  assessment,
  submission,
  onChanged,
}: {
  assessment: AssessmentRecord
  submission?: AssessmentSubmission
  onChanged: () => void
}) {
  const [submissionId, setSubmissionId] = useState('')
  const [attemptEndsAt, setAttemptEndsAt] = useState('')
  const [questions, setQuestions] = useState<AssessmentQuestion[]>([])
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [starting, setStarting] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [score, setScore] = useState<number | null>(null)

  async function start() {
    setStarting(true)
    setError('')
    try {
      const id = await startAssessmentAttempt(assessment.id)
      const attempt = await loadAttempt(id)
      if (!attempt || typeof attempt.attempt_ends_at !== 'string') {
        throw new Error('The attempt timer could not be loaded.')
      }
      const nextQuestions = await loadAssessmentQuestions(assessment.id)
      setSubmissionId(id)
      setAttemptEndsAt(attempt.attempt_ends_at)
      setQuestions(nextQuestions)
    } catch (startError) {
      setError(startError instanceof Error ? startError.message : 'Could not start the assessment.')
    } finally {
      setStarting(false)
    }
  }

  async function answer(questionId: string, value: string) {
    setAnswers((current) => ({ ...current, [questionId]: value }))
    try {
      await saveAssessmentAnswer(submissionId, questionId, value)
    } catch (answerError) {
      setError(answerError instanceof Error ? answerError.message : 'Could not save the answer.')
    }
  }

  async function submit() {
    setSubmitting(true)
    setError('')
    try {
      const finalScore = await submitAssessmentAttempt(submissionId)
      setScore(finalScore)
      setSubmissionId('')
      setQuestions([])
      onChanged()
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Could not submit.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <article className="assessment-card">
      <span className="assessment-card-type">{assessment.type}</span>
      <h3>{assessment.title}</h3>
      <p>{assessment.description || 'No description provided.'}</p>
      <div className="assessment-card-meta">
        <span><Clock3 size={14} /> {assessment.duration_mins} minutes</span>
        <span>{assessment.total_marks} marks</span>
      </div>
      {submission && (
        <div className={`status-pill status-${submission.status}`}>{submission.status}</div>
      )}
      {score !== null && <div className="notice notice-success">Auto score: {score}</div>}
      {error && <div className="notice notice-error" role="alert">{error}</div>}
      {!submissionId ? (
        <button className="dashboard-primary-button" disabled={starting} onClick={() => void start()} type="button">
          {starting ? 'Starting…' : 'Start or resume'}
          <Send size={15} />
        </button>
      ) : (
        <div className="assessment-attempt">
          <span className="assessment-timer">
            Server timer: {attemptEndsAt ? formatDate(attemptEndsAt) : 'Loading'}
          </span>
          {questions.map((question) => (
            <label key={question.id}>
              {question.prompt} ({question.points} marks)
              {question.type === 'mcq' ? (
                <select
                  onChange={(event) => void answer(question.id, event.target.value)}
                  value={answers[question.id] ?? ''}
                >
                  <option value="">Choose an answer</option>
                  {question.options.map((option) => (
                    <option key={option} value={option}>{option}</option>
                  ))}
                </select>
              ) : question.type === 'true_false' ? (
                <select
                  onChange={(event) => void answer(question.id, event.target.value)}
                  value={answers[question.id] ?? ''}
                >
                  <option value="">Choose</option>
                  <option value="True">True</option>
                  <option value="False">False</option>
                </select>
              ) : (
                <input
                  onChange={(event) => void answer(question.id, event.target.value)}
                  value={answers[question.id] ?? ''}
                />
              )}
            </label>
          ))}
          <button
            className="dashboard-primary-button"
            disabled={submitting}
            onClick={() => void submit()}
            type="button"
          >
            {submitting ? 'Submitting…' : 'Submit assessment'}
          </button>
        </div>
      )}
    </article>
  )
}

function SubmissionReviewList({
  assessments,
  role,
  submissions,
  onChanged,
}: {
  assessments: AssessmentRecord[]
  role: PortalRole
  submissions: AssessmentSubmission[]
  onChanged: () => void
}) {
  if (!assessments.length) {
    return (
      <div className="empty-state">
        <ClipboardCheck size={25} />
        <strong>No assessments yet</strong>
        <span>Create or publish an assessment for this batch.</span>
      </div>
    )
  }
  return (
    <div className="assessment-review-list">
      {assessments.map((assessment) => {
        const records = submissions.filter((submission) => submission.assessment_id === assessment.id)
        return (
          <section className="assessment-review-section" key={assessment.id}>
            <div className="assessment-review-heading">
              <div>
                <span>{assessment.type}</span>
                <h3>{assessment.title}</h3>
              </div>
              <strong>{records.length} submissions</strong>
            </div>
            {!records.length ? (
              <p>No submissions received.</p>
            ) : records.map((submission) => (
              <SubmissionReviewCard
                key={submission.id}
                assessment={assessment}
                role={role}
                submission={submission}
                onChanged={onChanged}
              />
            ))}
          </section>
        )
      })}
    </div>
  )
}

function SubmissionReviewCard({
  assessment,
  role,
  submission,
  onChanged,
}: {
  assessment: AssessmentRecord
  role: PortalRole
  submission: AssessmentSubmission
  onChanged: () => void
}) {
  const [score, setScore] = useState(
    typeof submission.total_score === 'number' ? String(submission.total_score) : '',
  )
  const [feedback, setFeedback] = useState(submission.feedback ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function grade(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const marks = Number(score)
    if (!Number.isFinite(marks) || marks < 0 || marks > assessment.total_marks) {
      setError(`Enter a mark between 0 and ${assessment.total_marks}.`)
      return
    }
    setSaving(true)
    setError('')
    try {
      await gradeSubmission(submission.id, marks, feedback)
      onChanged()
    } catch (gradeError) {
      setError(gradeError instanceof Error ? gradeError.message : 'Could not save the grade.')
    } finally {
      setSaving(false)
    }
  }

  async function download() {
    if (!submission.file_path) return
    try {
      const url = await createSubmissionSignedUrl(submission.file_path)
      window.open(url, '_blank', 'noopener,noreferrer')
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : 'Could not open the file.')
    }
  }

  return (
    <article className="assessment-submission-card">
      <div>
        <strong>{displayName(submission.student)}</strong>
        <span>
          Attempt {submission.attempt_number} · {submission.status}
          {submission.is_late ? ` · Late ${submission.late_by_minutes} min` : ''}
        </span>
      </div>
      {submission.file_path && (
        <button className="dashboard-text-link" onClick={() => void download()} type="button">
          <FileText size={15} /> Open PDF/submission
        </button>
      )}
      {error && <div className="notice notice-error" role="alert">{error}</div>}
      {role === 'teacher' ? (
        <form className="assessment-grade-form" onSubmit={(event) => void grade(event)}>
          <label>
            Marks
            <input
              max={assessment.total_marks}
              min="0"
              onChange={(event) => setScore(event.target.value)}
              required
              type="number"
              value={score}
            />
          </label>
          <label>
            Feedback
            <textarea
              maxLength={10000}
              onChange={(event) => setFeedback(event.target.value)}
              rows={2}
              value={feedback}
            />
          </label>
          <button className="dashboard-primary-button" disabled={saving} type="submit">
            {saving ? 'Saving…' : 'Save grade'}
          </button>
        </form>
      ) : (
        <span className="assessment-read-only"><ShieldCheck size={14} /> Read-only audit view</span>
      )}
    </article>
  )
}

function AdminAssessmentAudit({ batchId }: { batchId: string }) {
  const [audit, setAudit] = useState<Awaited<ReturnType<typeof loadAssessmentAudit>>>([])
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    void loadAssessmentAudit(batchId)
      .then((rows) => {
        if (active) setAudit(rows)
      })
      .catch((loadError) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load audit.')
      })
    return () => {
      active = false
    }
  }, [batchId])

  return (
    <section className="assessment-audit-panel">
      <div className="dashboard-form-heading">
        <strong>Submission audit trail</strong>
        <span>Read-only monitoring for late, missing, and grading activity.</span>
      </div>
      {error && <div className="notice notice-error" role="alert">{error}</div>}
      {!audit.length ? (
        <p>No audit activity recorded for this batch.</p>
      ) : audit.map((entry) => (
        <article key={entry.id}>
          <span>{entry.action.replaceAll('_', ' ')}</span>
          <time>{formatDate(entry.created_at)}</time>
          <code>{JSON.stringify(entry.details)}</code>
        </article>
      ))}
    </section>
  )
}

function ResultsPanel({
  batchId,
  profile,
  role,
}: {
  batchId: string
  profile: UserProfile
  role: PortalRole
}) {
  const [results, setResults] = useState<BatchResult[]>([])
  const [weights, setWeights] = useState<BatchWeights>({
    assignment_weight: 20,
    project_weight: 20,
    quiz_weight: 30,
    test_weight: 30,
  })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const weightKeys = [
    'assignment_weight',
    'project_weight',
    'quiz_weight',
    'test_weight',
  ] as const
  const weightValues = weightKeys.map((key) => weights[key])
  const weightsAreNumbers = weightValues.every(
    (value) => Number.isFinite(value) && value >= 0,
  )
  const weightTotal = weightValues.reduce((total, value) => total + value, 0)
  const weightsAreValid = weightsAreNumbers && weightTotal === 100
  const weightValidationError = !weightsAreNumbers
    ? 'Weights must be non-negative numbers.'
    : weightTotal !== 100
      ? `Weights must sum to 100%. Current total: ${weightTotal}%`
      : ''
  const missingCount = results.reduce(
    (total, result) => total + result.missing_count,
    0,
  )
  const ungradedCount = results.reduce(
    (total, result) => total + result.ungraded_count,
    0,
  )

  const refresh = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [nextResults, nextWeights] = await Promise.all([
        loadBatchResults(batchId),
        role === 'student' ? Promise.resolve(null) : loadBatchWeights(batchId),
      ])
      setResults(nextResults)
      if (nextWeights) setWeights(nextWeights)
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load results.')
    } finally {
      setLoading(false)
    }
  }, [batchId, role])

  useEffect(() => {
    let active = true
    async function load() {
      setError('')
      try {
        const [nextResults, nextWeights] = await Promise.all([
          loadBatchResults(batchId),
          role === 'student' ? Promise.resolve(null) : loadBatchWeights(batchId),
        ])
        if (!active) return
        setResults(nextResults)
        if (nextWeights) setWeights(nextWeights)
      } catch (loadError) {
        if (active) {
          setError(loadError instanceof Error ? loadError.message : 'Could not load results.')
        }
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [batchId, role])

  async function saveWeights() {
    if (!weightsAreValid) {
      setError(weightValidationError)
      return
    }
    setSaving(true)
    setError('')
    setNotice('')
    try {
      await saveBatchWeights(batchId, weights, profile.id)
      setNotice('Grading weights saved.')
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save weights.')
    } finally {
      setSaving(false)
    }
  }

  async function calculate() {
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const count = await calculateBatchResults(batchId)
      setNotice(`${count} student result(s) calculated.`)
      await refresh()
    } catch (calculateError) {
      setError(calculateError instanceof Error ? calculateError.message : 'Could not calculate results.')
    } finally {
      setSaving(false)
    }
  }

  async function publish() {
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const summary = await loadBatchPublishSummary(batchId)
      if (summary.missingCount > 0 || summary.ungradedCount > 0) {
        const confirmed = window.confirm(
          `Publish results with ${summary.missingCount} missing item(s) and `
          + `${summary.ungradedCount} ungraded item(s)? `
          + 'These results may be incomplete.',
        )
        if (!confirmed) {
          setNotice('Publishing cancelled.')
          return
        }
      }
      const count = await publishBatchResults(batchId)
      setNotice(`${count} result(s) published.`)
      await refresh()
    } catch (publishError) {
      setError(publishError instanceof Error ? publishError.message : 'Could not publish results.')
    } finally {
      setSaving(false)
    }
  }

  const visibleResults = role === 'student'
    ? results.filter((result) => result.published)
    : results

  if (loading) {
    return <div className="table-loading"><span className="loading-spinner" /> Loading results…</div>
  }
  return (
    <div className="assessment-results-panel">
      {error && <div className="notice notice-error" role="alert">{error}</div>}
      {notice && <div className="notice notice-success" role="status">{notice}</div>}
      {role !== 'student' && (
        <section className="assessment-weights-panel">
          <div className="dashboard-form-heading">
            <strong>Batch grading weights</strong>
            <span>Weights must total 100%.</span>
          </div>
          <div className="assessment-weight-grid">
            {weightKeys.map((key) => (
              <label key={key}>
                {key.replace('_weight', '')}
                <input
                  max="100"
                  min="0"
                  onChange={(event) => setWeights((current) => ({
                    ...current,
                    [key]: Number(event.target.value),
                  }))}
                  type="number"
                  value={weights[key]}
                />
              </label>
            ))}
          </div>
          {weightValidationError && (
            <div className="assessment-weight-validation" role="alert">
              {weightValidationError}
            </div>
          )}
          <div className="assessment-result-actions">
            <button
              className="dashboard-secondary-button"
              disabled={saving || !weightsAreValid}
              onClick={() => void saveWeights()}
              type="button"
            >
              Save weights
            </button>
            <button className="dashboard-primary-button" disabled={saving} onClick={() => void calculate()} type="button">
              Calculate results
            </button>
            <button className="dashboard-primary-button" disabled={saving} onClick={() => void publish()} type="button">
              Publish results
            </button>
          </div>
        </section>
      )}
      {role !== 'student' && (missingCount > 0 || ungradedCount > 0) && (
        <div className="notice notice-warning" role="alert">
          Publishing warning: {missingCount} missing item(s) and {ungradedCount} ungraded item(s)
          are present across the calculated batch results.
        </div>
      )}
      {!visibleResults.length ? (
        <div className="empty-state">
          <ClipboardCheck size={25} />
          <strong>
            {role === 'student' ? 'No published results' : 'No results calculated yet'}
          </strong>
          <span>
            {role === 'student'
              ? 'Published results will appear here after your teacher or administrator publishes them.'
              : 'Calculate this batch’s results after assessments have been graded.'}
          </span>
        </div>
      ) : (
        <div className="assessment-result-grid">
          {visibleResults.map((result) => (
            <article className="assessment-result-card" key={result.id}>
              <div>
                <span>{result.student?.unique_code ?? result.student?.full_name ?? 'Student'}</span>
                <strong>{result.final_percentage.toFixed(2)}%</strong>
              </div>
              <div className="assessment-result-statuses">
                <span className={`status-pill status-${result.published ? 'published' : 'draft'}`}>
                  {result.published ? 'Published' : 'Draft / Unpublished'}
                </span>
                {result.missing_count > 0 && (
                  <span className="status-pill status-warning">
                    Missing: {result.missing_count}
                  </span>
                )}
                {result.ungraded_count > 0 && (
                  <span className="status-pill status-warning">
                    Ungraded: {result.ungraded_count}
                  </span>
                )}
              </div>
              <span className="assessment-result-grade">
                Grade: {result.grade ?? 'Ungraded'}
              </span>
              <dl>
                <div><dt>Assignments</dt><dd>{result.assignment_score.toFixed(2)}%</dd></div>
                <div><dt>Projects</dt><dd>{result.project_score.toFixed(2)}%</dd></div>
                <div><dt>Quizzes</dt><dd>{result.quiz_score.toFixed(2)}%</dd></div>
                <div><dt>Tests</dt><dd>{result.test_score.toFixed(2)}%</dd></div>
                <div><dt>Missing</dt><dd>{result.missing_count}</dd></div>
                <div><dt>Ungraded</dt><dd>{result.ungraded_count}</dd></div>
                <div><dt>Late</dt><dd>{result.late_count}</dd></div>
              </dl>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}
