import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { AlertCircle, Check, Clock3, Plus, Send, X } from 'lucide-react'
import { supabase } from '../lib/supabase'

type Row = Record<string, unknown>
type CourseOption = { id: string; title: string }
type QuestionType = 'mcq' | 'true_false' | 'short_answer'
type DraftQuestion = {
  type: QuestionType
  prompt: string
  options: string
  answer: string
  points: string
}
type QuizQuestion = {
  id: string
  type: QuestionType
  prompt: string
  options: string[]
  points: number
}

function isRow(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function rowsFrom(value: unknown): Row[] {
  return Array.isArray(value) ? value.filter(isRow) : []
}

function isQuestionType(value: string): value is QuestionType {
  return value === 'mcq' || value === 'true_false' || value === 'short_answer'
}

function initialQuestion(): DraftQuestion {
  return { type: 'mcq', prompt: '', options: '', answer: '', points: '1' }
}

export function TeacherQuizPanel({
  courses,
  preselectedCourse,
  teacherId,
}: {
  courses: CourseOption[]
  preselectedCourse: string
  teacherId: string
}) {
  const [courseId, setCourseId] = useState(preselectedCourse === 'all' ? '' : preselectedCourse)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [timeLimit, setTimeLimit] = useState('')
  const [totalMarks, setTotalMarks] = useState('10')
  const [passingMarks, setPassingMarks] = useState('5')
  const [opensAt, setOpensAt] = useState('')
  const [closesAt, setClosesAt] = useState('')
  const [questions, setQuestions] = useState<DraftQuestion[]>([initialQuestion()])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  function updateQuestion(index: number, patch: Partial<DraftQuestion>) {
    setQuestions((current) => current.map((question, itemIndex) =>
      itemIndex === index ? { ...question, ...patch } : question,
    ))
  }

  async function createQuiz(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || !courseId) {
      setError('Choose one of your assigned courses.')
      return
    }

    let parsedQuestions: {
      question_type: QuestionType
      prompt: string
      options: string[]
      answer_key: string | boolean | Record<string, never>
      points: number
    }[]
    try {
      parsedQuestions = questions.map((question) => {
        const points = Number(question.points)
        const options = question.type === 'mcq'
          ? question.options.split(/\r?\n/).map((option) => option.trim()).filter(Boolean)
          : question.type === 'true_false' ? ['True', 'False'] : []
        if (!question.prompt.trim() || !Number.isFinite(points) || points <= 0) {
          throw new Error('Every question needs prompt text and positive marks.')
        }
        if (question.type === 'mcq' && (
          options.length < 2 || new Set(options).size !== options.length ||
          !options.includes(question.answer.trim())
        )) {
          throw new Error('MCQ questions need distinct options and a correct answer chosen from those options.')
        }
        if (question.type === 'true_false' && !['true', 'false'].includes(question.answer)) {
          throw new Error('Choose the correct True/False answer for every such question.')
        }
        return {
          question_type: question.type,
          prompt: question.prompt.trim(),
          options,
          answer_key: question.type === 'mcq'
            ? question.answer.trim()
            : question.type === 'true_false'
              ? question.answer === 'true'
              : {},
          points,
        }
      })
    } catch (validationError) {
      setError(validationError instanceof Error ? validationError.message : 'Review the quiz questions.')
      return
    }
    const scoreTotal = parsedQuestions.reduce((sum, question) => sum + question.points, 0)
    const maximum = Number(totalMarks)
    const passing = Number(passingMarks)
    if (!Number.isFinite(maximum) || maximum <= 0 || scoreTotal > maximum) {
      setError(`Question marks total ${scoreTotal}; set quiz total marks to at least that value.`)
      return
    }
    if (!Number.isFinite(passing) || passing < 0 || passing > maximum) {
      setError('Passing marks must be between zero and the quiz total.')
      return
    }
    if (opensAt && closesAt && new Date(closesAt) <= new Date(opensAt)) {
      setError('The closing time must be later than the opening time.')
      return
    }

    setSaving(true)
    setError('')
    setNotice('')
    let createdQuizId = ''
    try {
      const { data: quiz, error: quizError } = await supabase
        .from('quizzes')
        .insert({
          course_id: courseId,
          title: title.trim(),
          description: description.trim(),
          time_limit_minutes: timeLimit ? Number(timeLimit) : null,
          total_marks: maximum,
          passing_marks: passing,
          opens_at: opensAt ? new Date(opensAt).toISOString() : null,
          closes_at: closesAt ? new Date(closesAt).toISOString() : null,
          status: 'draft',
          created_by: teacherId,
        })
        .select('id')
        .single()
      if (quizError) throw quizError
      createdQuizId = quiz.id

      const { error: questionError } = await supabase
        .from('quiz_questions')
        .insert(parsedQuestions.map((question, position) => ({
          quiz_id: createdQuizId,
          ...question,
          position,
        })))
      if (questionError) throw questionError

      const { error: publishError } = await supabase
        .from('quizzes')
        .update({ status: 'published' })
        .eq('id', createdQuizId)
      if (publishError) throw publishError

      setTitle('')
      setDescription('')
      setTimeLimit('')
      setTotalMarks('10')
      setPassingMarks('5')
      setOpensAt('')
      setClosesAt('')
      setQuestions([initialQuestion()])
      setNotice('Quiz published to approved students in the selected course.')
    } catch (createError) {
      const message = createError instanceof Error ? createError.message : 'Could not publish the quiz.'
      if (createdQuizId) {
        const { error: cleanupError } = await supabase
          .from('quizzes')
          .delete()
          .eq('id', createdQuizId)
        setError(cleanupError
          ? `${message} Draft cleanup failed: ${cleanupError.message}`
          : message)
      } else {
        setError(message)
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="quiz-workflow">
      <form className="dashboard-form" onSubmit={(event) => void createQuiz(event)}>
        <div className="dashboard-form-heading">
          <strong>Create a quiz or test</strong>
          <span>MCQ and True/False questions are auto-graded; short answers need teacher review.</span>
        </div>
        {error && <div className="notice notice-error" role="alert"><AlertCircle size={16} />{error}</div>}
        {notice && <div className="notice notice-success" role="status"><Check size={16} />{notice}</div>}
        <label>
          Assigned course
          <select onChange={(event) => setCourseId(event.target.value)} required value={courseId}>
            <option value="">Choose a course</option>
            {courses.map((course) => <option key={course.id} value={course.id}>{course.title}</option>)}
          </select>
        </label>
        <label>
          Quiz title
          <input maxLength={160} onChange={(event) => setTitle(event.target.value)} required value={title} />
        </label>
        <label className="dashboard-form-wide">
          Description
          <textarea maxLength={3000} onChange={(event) => setDescription(event.target.value)} rows={2} value={description} />
        </label>
        <label>
          Time limit (minutes, optional)
          <input min="1" onChange={(event) => setTimeLimit(event.target.value)} type="number" value={timeLimit} />
        </label>
        <label>
          Total marks
          <input min="0.01" onChange={(event) => setTotalMarks(event.target.value)} required step="0.01" type="number" value={totalMarks} />
        </label>
        <label>
          Passing marks
          <input min="0" onChange={(event) => setPassingMarks(event.target.value)} required step="0.01" type="number" value={passingMarks} />
        </label>
        <label>
          Opens at (optional)
          <input onChange={(event) => setOpensAt(event.target.value)} type="datetime-local" value={opensAt} />
        </label>
        <label>
          Closes at (optional)
          <input onChange={(event) => setClosesAt(event.target.value)} type="datetime-local" value={closesAt} />
        </label>
        <div className="quiz-question-list dashboard-form-wide">
          <div className="quiz-question-list-heading">
            <strong>Questions</strong>
            <button className="small-action" onClick={() => setQuestions((current) => [...current, initialQuestion()])} type="button">
              <Plus size={15} /> Add question
            </button>
          </div>
          {questions.map((question, index) => (
            <fieldset className="quiz-question-editor" key={index}>
              <legend>Question {index + 1}</legend>
              <label>
                Question type
                <select
                  onChange={(event) => updateQuestion(index, {
                    ...(isQuestionType(event.target.value) ? { type: event.target.value } : {}),
                    answer: '',
                  })}
                  value={question.type}
                >
                  <option value="mcq">Multiple choice</option>
                  <option value="true_false">True / False</option>
                  <option value="short_answer">Short answer</option>
                </select>
              </label>
              <label>
                Marks
                <input
                  min="0.01"
                  onChange={(event) => updateQuestion(index, { points: event.target.value })}
                  required
                  step="0.01"
                  type="number"
                  value={question.points}
                />
              </label>
              <label className="dashboard-form-wide">
                Prompt
                <textarea
                  maxLength={3000}
                  onChange={(event) => updateQuestion(index, { prompt: event.target.value })}
                  required
                  rows={2}
                  value={question.prompt}
                />
              </label>
              {question.type === 'mcq' && (
                <>
                  <label>
                    Options (one per line)
                    <textarea
                      onChange={(event) => updateQuestion(index, { options: event.target.value })}
                      required
                      rows={4}
                      value={question.options}
                    />
                  </label>
                  <label>
                    Correct option
                    <select
                      onChange={(event) => updateQuestion(index, { answer: event.target.value })}
                      required
                      value={question.answer}
                    >
                      <option value="">Choose the correct option</option>
                      {question.options.split(/\r?\n/).map((option) => option.trim()).filter(Boolean).map((option, optionIndex) => (
                        <option key={`${optionIndex}-${option}`} value={option}>{option}</option>
                      ))}
                    </select>
                  </label>
                </>
              )}
              {question.type === 'true_false' && (
                <label>
                  Correct answer
                  <select
                    onChange={(event) => updateQuestion(index, { answer: event.target.value })}
                    required
                    value={question.answer}
                  >
                    <option value="">Choose answer</option>
                    <option value="true">True</option>
                    <option value="false">False</option>
                  </select>
                </label>
              )}
              {question.type === 'short_answer' && (
                <p className="quiz-editor-note">Student answers are saved without exposing an answer key.</p>
              )}
              {questions.length > 1 && (
                <button
                  aria-label={`Remove question ${index + 1}`}
                  className="small-action small-action-reject"
                  onClick={() => setQuestions((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                  type="button"
                >
                  <X size={15} /> Remove question
                </button>
              )}
            </fieldset>
          ))}
        </div>
        <button className="dashboard-primary-button" disabled={saving || courses.length === 0} type="submit">
          {saving ? 'Publishing…' : 'Publish quiz'}
        </button>
      </form>
      <TeacherQuizReviewPanel />
    </div>
  )
}

export function StudentQuizPanel({
  rows,
  studentId,
  onChanged,
}: {
  rows: Row[]
  studentId: string
  onChanged: () => void
}) {
  if (!rows.length) {
    return (
      <div className="empty-state">
        <Clock3 size={24} />
        <strong>No published quizzes</strong>
        <span>Quizzes for your enrolled courses will appear here.</span>
      </div>
    )
  }
  return (
    <div className="work-card-list">
      {rows.map((row) => (
        <StudentQuizCard
          key={String(row.id)}
          row={row}
          studentId={studentId}
          onChanged={onChanged}
        />
      ))}
    </div>
  )
}

function StudentQuizCard({
  row,
  studentId,
  onChanged,
}: {
  row: Row
  studentId: string
  onChanged: () => void
}) {
  const [attemptId, setAttemptId] = useState('')
  const [startedAt, setStartedAt] = useState('')
  const [questions, setQuestions] = useState<QuizQuestion[]>([])
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState('')
  const id = String(row.id)
  const history = Array.isArray(row.attempts) ? row.attempts.filter(isRow) : []

  async function loadQuestions(quizId: string) {
    if (!supabase) throw new Error('Supabase is not configured.')
    const { data, error: questionError } = await supabase.rpc('get_quiz_questions', {
      p_quiz_id: quizId,
    })
    if (questionError) throw questionError
    const parsed = rowsFrom(data).flatMap((question) => {
      const options = Array.isArray(question.options)
        ? question.options.filter((option): option is string => typeof option === 'string')
        : []
      return typeof question.question_id === 'string' &&
        typeof question.prompt === 'string' &&
        typeof question.question_type === 'string' &&
        isQuestionType(question.question_type) &&
        typeof question.points === 'number'
        ? [{
            id: question.question_id,
            prompt: question.prompt,
            type: question.question_type,
            options,
            points: question.points,
          }]
        : []
    })
    if (!parsed.length) throw new Error('This quiz has no available questions.')
    setQuestions(parsed)
  }

  async function start() {
    if (!supabase) return
    setStarting(true)
    setError('')
    setResult('')
    try {
      const { data: activeAttempts, error: attemptQueryError } = await supabase
        .from('quiz_attempts')
        .select('id, started_at')
        .eq('quiz_id', id)
        .eq('student_id', studentId)
        .eq('status', 'in_progress')
        .order('started_at', { ascending: false })
        .limit(1)
      if (attemptQueryError) throw attemptQueryError

      const activeAttempt = rowsFrom(activeAttempts)[0]
      if (activeAttempt && typeof activeAttempt.id === 'string' && typeof activeAttempt.started_at === 'string') {
        await loadQuestions(id)
        const { data: savedAnswers, error: answerError } = await supabase
          .from('quiz_attempt_answers')
          .select('question_id, answer')
          .eq('attempt_id', activeAttempt.id)
        if (answerError) throw answerError
        setAnswers(Object.fromEntries(
          rowsFrom(savedAnswers).flatMap((answer) =>
            typeof answer.question_id === 'string'
              ? [[answer.question_id, String(answer.answer ?? '')]]
              : [],
          ),
        ))
        setAttemptId(activeAttempt.id)
        setStartedAt(activeAttempt.started_at)
      } else {
        const { data: newAttempt, error: insertError } = await supabase
          .from('quiz_attempts')
          .insert({ quiz_id: id, student_id: studentId, status: 'in_progress' })
          .select('id, started_at')
          .single()
        if (insertError) throw insertError
        await loadQuestions(id)
        setAttemptId(newAttempt.id)
        setStartedAt(newAttempt.started_at)
        setAnswers({})
      }
    } catch (startError) {
      setError(startError instanceof Error ? startError.message : 'Could not start this quiz.')
    } finally {
      setStarting(false)
    }
  }

  return (
    <article className="student-work-card">
      <div className="student-work-heading">
        <div>
          <span className="course-category-label">{displayCell(row.course)}</span>
          <h3>{displayCell(row.title)}</h3>
        </div>
        <span className={`status-pill status-${displayCell(row.status)}`}>{displayCell(row.status)}</span>
      </div>
      <p>{displayCell(row.description)}</p>
      <div className="student-work-meta">
        <span>{displayCell(row.total_marks)} marks</span>
        <span>Pass: {displayCell(row.passing_marks)}</span>
        {typeof row.time_limit_minutes === 'number' && <span>{row.time_limit_minutes} minute time limit</span>}
      </div>
      {history.length > 0 && (
        <details className="quiz-history">
          <summary>Attempt history ({history.length})</summary>
          {history.map((attempt) => (
            <p key={String(attempt.id)}>
              {displayCell(attempt.status)} · Score {displayCell(attempt.auto_score)} · {displayCell(attempt.submitted_at)}
              {typeof attempt.feedback === 'string' && attempt.feedback ? ` · ${attempt.feedback}` : ''}
            </p>
          ))}
        </details>
      )}
      {error && <div className="notice notice-error" role="alert">{error}</div>}
      {result && <div className="notice notice-success" role="status">{result}</div>}
      {attemptId && questions.length > 0 ? (
        <QuizAttemptForm
          key={attemptId}
          attemptId={attemptId}
          questions={questions}
          initialAnswers={answers}
          startedAt={startedAt}
          timeLimit={typeof row.time_limit_minutes === 'number' ? row.time_limit_minutes : null}
          onError={setError}
          onComplete={(message) => {
            setResult(message)
            setAttemptId('')
            setStartedAt('')
            setQuestions([])
            onChanged()
          }}
        />
      ) : (
        <button className="dashboard-primary-button" disabled={starting} onClick={() => void start()} type="button">
          {starting ? 'Loading quiz…' : 'Start or resume quiz'} <Send size={15} />
        </button>
      )}
    </article>
  )
}

function TeacherQuizReviewPanel() {
  const [attempts, setAttempts] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)

  useEffect(() => {
    let active = true
    async function loadReviews() {
      if (!supabase) {
        setError('Supabase is not configured.')
        setLoading(false)
        return
      }
      setLoading(true)
      setError('')
      const attemptResult = await supabase
        .from('quiz_attempts')
        .select('id, quiz_id, student_id, status, auto_score, manual_score, submitted_at, feedback, quiz:quizzes(title,total_marks,course_id,course:courses(title)), student:profiles!quiz_attempts_student_id_fkey(full_name,email)')
        .in('status', ['submitted', 'expired', 'graded'])
        .order('submitted_at', { ascending: false })
      if (!active) return
      if (attemptResult.error) {
        setError(attemptResult.error.message)
        setLoading(false)
        return
      }
      const attemptRows = rowsFrom(attemptResult.data)
      const attemptIds = attemptRows.flatMap((attempt) => typeof attempt.id === 'string' ? [attempt.id] : [])
      const quizIds = [...new Set(
        attemptRows.flatMap((attempt) => typeof attempt.quiz_id === 'string' ? [attempt.quiz_id] : []),
      )]
      const [questionResult, answerResult] = await Promise.all([
        quizIds.length
          ? supabase
              .from('quiz_questions')
              .select('id, quiz_id, prompt, points')
              .in('quiz_id', quizIds)
              .eq('question_type', 'short_answer')
          : Promise.resolve({ data: [], error: null }),
        attemptIds.length
          ? supabase
              .from('quiz_attempt_answers')
              .select('attempt_id, question_id, answer, awarded_marks, teacher_feedback')
              .in('attempt_id', attemptIds)
          : Promise.resolve({ data: [], error: null }),
      ])
      if (!active) return
      if (questionResult.error || answerResult.error) {
        setError(questionResult.error?.message ?? answerResult.error?.message ?? 'Could not load written quiz answers.')
        setLoading(false)
        return
      }
      const answerByAttemptQuestion = new Map(
        rowsFrom(answerResult.data).map((answer) => [
          `${String(answer.attempt_id)}:${String(answer.question_id)}`,
          answer,
        ]),
      )
      const questionsByQuiz = new Map<string, Row[]>()
      for (const question of rowsFrom(questionResult.data)) {
        if (typeof question.quiz_id !== 'string') continue
        questionsByQuiz.set(question.quiz_id, [
          ...(questionsByQuiz.get(question.quiz_id) ?? []),
          question,
        ])
      }
      setAttempts(attemptRows.flatMap((attempt) => {
        if (typeof attempt.id !== 'string' || typeof attempt.quiz_id !== 'string') return []
        const writtenQuestions = (questionsByQuiz.get(attempt.quiz_id) ?? []).map((question) => ({
          ...question,
          answer: answerByAttemptQuestion.get(`${attempt.id}:${String(question.id)}`) ?? null,
        }))
        return writtenQuestions.length ? [{ ...attempt, written_questions: writtenQuestions }] : []
      }))
      setLoading(false)
    }
    void loadReviews()
    return () => {
      active = false
    }
  }, [refreshKey])

  return (
    <section className="quiz-review-section">
      <div className="quiz-question-list-heading">
        <div>
          <h3>Written-answer review</h3>
          <p>Review student responses and award marks for short-answer questions.</p>
        </div>
        <button className="small-action" disabled={loading} onClick={() => setRefreshKey((key) => key + 1)} type="button">
          Refresh
        </button>
      </div>
      {error && <div className="notice notice-error" role="alert">{error}</div>}
      {loading ? (
        <div className="table-loading" role="status">
          <span className="loading-spinner" /> Loading written answers…
        </div>
      ) : attempts.length === 0 ? (
        <div className="empty-state">
          <Check size={24} />
          <strong>No written answers to review</strong>
          <span>Submitted short-answer quiz responses will appear here.</span>
        </div>
      ) : (
        <div className="work-card-list">
          {attempts.map((attempt) => (
            <QuizReviewCard
              key={String(attempt.id)}
              row={attempt}
              onGraded={() => setRefreshKey((key) => key + 1)}
            />
          ))}
        </div>
      )}
    </section>
  )
}

function QuizReviewCard({ row, onGraded }: { row: Row; onGraded: () => void }) {
  const [marks, setMarks] = useState<Record<string, string>>({})
  const [feedback, setFeedback] = useState<Record<string, string>>({})
  const [overallFeedback, setOverallFeedback] = useState(typeof row.feedback === 'string' ? row.feedback : '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const quiz = isRow(row.quiz) ? row.quiz : {}
  const student = isRow(row.student) ? row.student : {}
  const questions = Array.isArray(row.written_questions)
    ? row.written_questions.filter(isRow)
    : []

  async function grade(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    const grades = questions.map((question) => {
      const answer = isRow(question.answer) ? question.answer : {}
      const points = Number(question.points)
      const awardedMarks = Number(marks[String(question.id)] ?? answer.awarded_marks)
      return {
        question_id: String(question.id),
        awarded_marks: awardedMarks,
        teacher_feedback: feedback[String(question.id)] ?? (
          typeof answer.teacher_feedback === 'string' ? answer.teacher_feedback : ''
        ),
        points,
      }
    })
    if (grades.some((grade) =>
      !Number.isFinite(grade.awarded_marks) ||
      grade.awarded_marks < 0 ||
      grade.awarded_marks > grade.points,
    )) {
      setError('Enter a mark between zero and the maximum for each written question.')
      return
    }
    setSaving(true)
    setError('')
    const { error: gradeError } = await supabase.rpc('grade_quiz_attempt', {
      p_attempt_id: String(row.id),
      p_grades: grades.map(({ question_id, awarded_marks, teacher_feedback }) => ({
        question_id,
        awarded_marks,
        teacher_feedback: teacher_feedback.trim() || null,
      })),
      p_feedback: overallFeedback.trim() || null,
    })
    setSaving(false)
    if (gradeError) {
      setError(gradeError.message)
      return
    }
    onGraded()
  }

  return (
    <article className="student-work-card">
      <div className="student-work-heading">
        <div>
          <span className="course-category-label">{displayCell(quiz.course)} · {displayCell(quiz.title)}</span>
          <h3>{displayCell(student.full_name)} · {displayCell(row.status)}</h3>
          <span>Auto-graded: {displayCell(row.auto_score)} / {displayCell(quiz.total_marks)}</span>
        </div>
      </div>
      <form className="quiz-grading-form" onSubmit={(event) => void grade(event)}>
        {questions.map((question, index) => {
          const answer = isRow(question.answer) ? question.answer : {}
          const answerValue = answer.answer
          const shownAnswer = typeof answerValue === 'string'
            ? answerValue
            : answerValue === null || answerValue === undefined
              ? 'No response submitted'
              : JSON.stringify(answerValue)
          return (
            <fieldset className="quiz-review-question" key={String(question.id)}>
              <legend>{index + 1}. {displayCell(question.prompt)} ({displayCell(question.points)} marks)</legend>
              <p className="quiz-student-answer">{shownAnswer}</p>
              <label>
                Awarded marks
                <input
                  max={Number(question.points)}
                  min="0"
                  onChange={(event) => setMarks((current) => ({
                    ...current,
                    [String(question.id)]: event.target.value,
                  }))}
                  required
                  step="0.01"
                  type="number"
                  value={marks[String(question.id)] ?? (
                    typeof answer.awarded_marks === 'number' ? String(answer.awarded_marks) : ''
                  )}
                />
              </label>
              <label>
                Question feedback
                <textarea
                  maxLength={3000}
                  onChange={(event) => setFeedback((current) => ({
                    ...current,
                    [String(question.id)]: event.target.value,
                  }))}
                  rows={2}
                  value={feedback[String(question.id)] ?? (
                    typeof answer.teacher_feedback === 'string' ? answer.teacher_feedback : ''
                  )}
                />
              </label>
            </fieldset>
          )
        })}
        <label className="quiz-overall-feedback">
          Overall feedback
          <textarea
            maxLength={5000}
            onChange={(event) => setOverallFeedback(event.target.value)}
            rows={2}
            value={overallFeedback}
          />
        </label>
        {error && <div className="notice notice-error" role="alert">{error}</div>}
        <button className="dashboard-primary-button" disabled={saving} type="submit">
          {saving ? 'Saving grade…' : 'Save written-answer grade'}
        </button>
      </form>
    </article>
  )
}

function QuizAttemptForm({
  attemptId,
  questions,
  initialAnswers,
  startedAt,
  timeLimit,
  onError,
  onComplete,
}: {
  attemptId: string
  questions: QuizQuestion[]
  initialAnswers: Record<string, string>
  startedAt: string
  timeLimit: number | null
  onError: (message: string) => void
  onComplete: (message: string) => void
}) {
  const [answers, setAnswers] = useState(initialAnswers)
  const [secondsRemaining, setSecondsRemaining] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const submitting = useRef(false)

  const submit = useCallback(async () => {
    if (!supabase || submitting.current) return
    submitting.current = true
    setSaving(true)
    onError('')
    try {
      const answerRows = questions.flatMap((question) => {
        const value = answers[question.id]
        if (value === undefined || value === '') return []
        return [{
          attempt_id: attemptId,
          question_id: question.id,
          answer: question.type === 'true_false' ? value === 'true' : value,
        }]
      })
      if (answerRows.length) {
        const { error: answerError } = await supabase
          .from('quiz_attempt_answers')
          .upsert(answerRows, { onConflict: 'attempt_id,question_id' })
        if (answerError) throw answerError
      }
      const { data, error: submitError } = await supabase.rpc('submit_quiz_attempt', {
        p_attempt_id: attemptId,
      })
      if (submitError) throw submitError
      const resultRow = rowsFrom(data)[0]
      const status = resultRow?.attempt_status === 'expired' ? 'Time expired' : 'Quiz submitted'
      const score = Number(resultRow?.auto_score ?? 0)
      onComplete(`${status}. Automatically graded marks: ${score}. Short answers are pending teacher review.`)
    } catch (submitError) {
      submitting.current = false
      onError(submitError instanceof Error ? submitError.message : 'Could not submit the quiz.')
    } finally {
      setSaving(false)
    }
  }, [answers, attemptId, onComplete, onError, questions])

  useEffect(() => {
    if (!startedAt || !timeLimit || submitting.current) return
    const deadline = new Date(startedAt).getTime() + timeLimit * 60_000
    const timer = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
      setSecondsRemaining(remaining)
      if (remaining === 0) void submit()
    }, 1000)
    return () => window.clearInterval(timer)
  }, [startedAt, submit, timeLimit])

  const timeLabel = secondsRemaining === null
    ? 'Starting timer…'
    : `${Math.floor(secondsRemaining / 60)}:${String(secondsRemaining % 60).padStart(2, '0')} remaining`

  return (
    <form className="quiz-attempt-form" onSubmit={(event) => {
      event.preventDefault()
      void submit()
    }}>
      {timeLimit !== null && <p className="quiz-countdown" role="timer"><Clock3 size={15} />{timeLabel}</p>}
      {questions.map((question, index) => (
        <fieldset className="quiz-attempt-question" key={question.id}>
          <legend>{index + 1}. {question.prompt} <span>({question.points} marks)</span></legend>
          {question.type === 'short_answer' ? (
            <textarea
              maxLength={10000}
              onChange={(event) => setAnswers((current) => ({ ...current, [question.id]: event.target.value }))}
              rows={3}
              value={answers[question.id] ?? ''}
            />
          ) : (
            <div className="quiz-options">
              {(question.type === 'true_false' ? ['True', 'False'] : question.options).map((option) => {
                const value = question.type === 'true_false' ? option.toLowerCase() : option
                return (
                  <label key={option}>
                    <input
                      checked={answers[question.id] === value}
                      name={`answer-${question.id}`}
                      onChange={() => setAnswers((current) => ({ ...current, [question.id]: value }))}
                      type="radio"
                      value={value}
                    />
                    {option}
                  </label>
                )
              })}
            </div>
          )}
        </fieldset>
      ))}
      <button className="dashboard-primary-button" disabled={saving} type="submit">
        {saving ? 'Submitting…' : 'Submit quiz'}
      </button>
    </form>
  )
}

function displayCell(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'string') return value
  if (typeof value === 'number') return String(value)
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (isRow(value)) {
    const preferred = value.title ?? value.full_name ?? value.name
    return typeof preferred === 'string' ? preferred : '—'
  }
  return '—'
}
