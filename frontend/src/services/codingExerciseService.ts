import { supabase, type PortalRole } from '../lib/supabase'

export interface CodingCourseOption {
  id: string
  title: string
  category: string
}

export interface CodingExercise {
  id: string
  course_id: string
  created_by: string
  title: string
  language: 'javascript' | 'typescript' | 'python' | 'dart' | 'kotlin' | 'swift'
  prompt: string
  instructions: string
  starter_code: string
  due_at: string | null
  allow_late_submission: boolean
  late_until: string | null
  max_marks: number
  status: 'draft' | 'published' | 'closed'
}

export interface CodingExerciseSubmission {
  id: string
  exercise_id: string
  student_id: string
  attempt_number: number
  status: 'draft' | 'submitted' | 'returned' | 'graded'
  source_code: string
  notes: string
  submitted_at: string | null
  is_late: boolean
  late_by_minutes: number
  marks: number | null
  feedback: string | null
  student: { full_name: string; email: string; unique_code: string | null } | null
}

export interface CodingExecutionStage {
  stdout: string
  stderr: string
  output: string
  code: number | null
  signal: string | null
  status: string | null
  message: string | null
}

export interface CodingExecutionResult {
  language: string
  version: string
  compile: CodingExecutionStage | null
  run: CodingExecutionStage | null
}

type Row = Record<string, unknown>

function isRow(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function rowsFrom(value: unknown): Row[] {
  return Array.isArray(value) ? value.filter(isRow) : []
}

function relation(value: unknown): Row | null {
  if (isRow(value)) return value
  if (Array.isArray(value) && isRow(value[0])) return value[0]
  return null
}

function requireClient() {
  if (!supabase) throw new Error('Supabase is not configured.')
  return supabase
}

function parseExecutionStage(value: unknown): CodingExecutionStage | null {
  if (!isRow(value)) return null
  if (
    typeof value.stdout !== 'string'
    || typeof value.stderr !== 'string'
    || typeof value.output !== 'string'
    || (value.code !== null && typeof value.code !== 'number')
    || (value.signal !== null && typeof value.signal !== 'string')
    || (value.status !== null && typeof value.status !== 'string')
    || (value.message !== null && typeof value.message !== 'string')
  ) return null
  return {
    stdout: value.stdout,
    stderr: value.stderr,
    output: value.output,
    code: value.code,
    signal: value.signal,
    status: value.status,
    message: value.message,
  }
}

function parseExecutionResult(value: unknown): CodingExecutionResult {
  if (!isRow(value) || typeof value.language !== 'string' || typeof value.version !== 'string') {
    throw new Error('The code runner returned an invalid response.')
  }
  const compile = value.compile === null ? null : parseExecutionStage(value.compile)
  const run = value.run === null ? null : parseExecutionStage(value.run)
  if ((value.compile !== null && !compile) || (value.run !== null && !run) || (!compile && !run)) {
    throw new Error('The code runner returned an incomplete response.')
  }
  return { language: value.language, version: value.version, compile, run }
}

export async function executeCodingExercise(input: {
  exerciseId: string
  code: string
  stdin: string
}): Promise<CodingExecutionResult> {
  const { data, error } = await requireClient().functions.invoke('run-coding-exercise', {
    body: input,
  })
  if (error) {
    if (error.context instanceof Response) {
      let body: unknown
      try {
        body = await error.context.json()
      } catch {
        throw error
      }
      if (isRow(body) && typeof body.error === 'string') throw new Error(body.error)
    }
    throw error
  }
  return parseExecutionResult(data)
}

function parseLanguage(value: unknown): CodingExercise['language'] | null {
  return value === 'javascript'
    || value === 'typescript'
    || value === 'python'
    || value === 'dart'
    || value === 'kotlin'
    || value === 'swift'
    ? value
    : null
}

function parseExercise(row: Row): CodingExercise | null {
  const language = parseLanguage(row.language)
  if (
    typeof row.id !== 'string'
    || typeof row.course_id !== 'string'
    || typeof row.created_by !== 'string'
    || typeof row.title !== 'string'
    || !language
    || typeof row.prompt !== 'string'
    || typeof row.instructions !== 'string'
    || typeof row.starter_code !== 'string'
    || typeof row.max_marks !== 'number'
    || typeof row.allow_late_submission !== 'boolean'
    || (row.status !== 'draft' && row.status !== 'published' && row.status !== 'closed')
  ) return null
  return {
    id: row.id,
    course_id: row.course_id,
    created_by: row.created_by,
    title: row.title,
    language,
    prompt: row.prompt,
    instructions: row.instructions,
    starter_code: row.starter_code,
    due_at: typeof row.due_at === 'string' ? row.due_at : null,
    allow_late_submission: row.allow_late_submission,
    late_until: typeof row.late_until === 'string' ? row.late_until : null,
    max_marks: row.max_marks,
    status: row.status,
  }
}

function parseSubmission(row: Row): CodingExerciseSubmission | null {
  const student = relation(row.student)
  if (
    typeof row.id !== 'string'
    || typeof row.exercise_id !== 'string'
    || typeof row.student_id !== 'string'
    || typeof row.attempt_number !== 'number'
    || (row.status !== 'draft'
      && row.status !== 'submitted'
      && row.status !== 'returned'
      && row.status !== 'graded')
    || typeof row.source_code !== 'string'
    || typeof row.notes !== 'string'
    || typeof row.is_late !== 'boolean'
    || typeof row.late_by_minutes !== 'number'
  ) return null
  return {
    id: row.id,
    exercise_id: row.exercise_id,
    student_id: row.student_id,
    attempt_number: row.attempt_number,
    status: row.status,
    source_code: row.source_code,
    notes: row.notes,
    submitted_at: typeof row.submitted_at === 'string' ? row.submitted_at : null,
    is_late: row.is_late,
    late_by_minutes: row.late_by_minutes,
    marks: typeof row.marks === 'number' ? row.marks : null,
    feedback: typeof row.feedback === 'string' ? row.feedback : null,
    student: student
      && typeof student.full_name === 'string'
      && typeof student.email === 'string'
      ? {
          full_name: student.full_name,
          email: student.email,
          unique_code: typeof student.unique_code === 'string' ? student.unique_code : null,
        }
      : null,
  }
}

export async function loadCodingCourses(
  role: Extract<PortalRole, 'student' | 'teacher'>,
  userId: string,
): Promise<CodingCourseOption[]> {
  const client = requireClient()
  let courseIds: string[] | null = null
  if (role === 'student') {
    const enrollmentResult = await client
      .from('enrollments')
      .select('course_id')
      .eq('student_id', userId)
      .eq('status', 'approved')
    if (enrollmentResult.error) throw enrollmentResult.error
    courseIds = [...new Set(rowsFrom(enrollmentResult.data).flatMap((row) =>
      typeof row.course_id === 'string' ? [row.course_id] : [],
    ))]
    if (!courseIds.length) return []
  }

  let query = client
    .from('courses')
    .select('id,title,category:course_categories(name)')
    .order('title')
  if (role === 'teacher') query = query.eq('teacher_id', userId)
  if (courseIds) query = query.in('id', courseIds)
  const result = await query
  if (result.error) throw result.error
  return rowsFrom(result.data).flatMap((row) => {
    if (typeof row.id !== 'string' || typeof row.title !== 'string') return []
    const category = relation(row.category)
    return [{
      id: row.id,
      title: row.title,
      category: typeof category?.name === 'string' ? category.name : 'Course',
    }]
  })
}

export async function loadCodingExerciseWorkspace(
  courseId: string,
  role: Extract<PortalRole, 'student' | 'teacher'>,
  userId: string,
): Promise<{ exercises: CodingExercise[]; submissions: CodingExerciseSubmission[] }> {
  const client = requireClient()
  const exerciseResult = await client
    .from('coding_exercises')
    .select('id,course_id,created_by,title,language,prompt,instructions,starter_code,due_at,allow_late_submission,late_until,max_marks,status')
    .eq('course_id', courseId)
    .order('created_at', { ascending: false })
  if (exerciseResult.error) throw exerciseResult.error
  const exercises = rowsFrom(exerciseResult.data).flatMap((row) => {
    const exercise = parseExercise(row)
    return exercise ? [exercise] : []
  })
  const exerciseIds = exercises.map((exercise) => exercise.id)
  if (!exerciseIds.length) return { exercises, submissions: [] }

  let submissionQuery = client
    .from('coding_exercise_submissions')
    .select(`
      id,exercise_id,student_id,attempt_number,status,source_code,notes,
      submitted_at,is_late,late_by_minutes,marks,feedback,
      student:profiles!coding_exercise_submissions_student_id_fkey(full_name,email,unique_code)
    `)
    .in('exercise_id', exerciseIds)
    .order('submitted_at', { ascending: false })
  if (role === 'student') submissionQuery = submissionQuery.eq('student_id', userId)
  const submissionResult = await submissionQuery
  if (submissionResult.error) throw submissionResult.error
  return {
    exercises,
    submissions: rowsFrom(submissionResult.data).flatMap((row) => {
      const submission = parseSubmission(row)
      return submission ? [submission] : []
    }),
  }
}

export async function saveCodingExercise(input: {
  id?: string
  courseId: string
  createdBy: string
  title: string
  language: CodingExercise['language']
  prompt: string
  instructions: string
  starterCode: string
  dueAt: string | null
  allowLateSubmission: boolean
  lateUntil: string | null
  maxMarks: number
  status: CodingExercise['status']
}): Promise<void> {
  const client = requireClient()
  const values = {
    course_id: input.courseId,
    title: input.title.trim(),
    language: input.language,
    prompt: input.prompt.trim(),
    instructions: input.instructions.trim(),
    starter_code: input.starterCode,
    due_at: input.dueAt,
    allow_late_submission: input.allowLateSubmission,
    late_until: input.allowLateSubmission ? input.lateUntil : null,
    max_marks: input.maxMarks,
    status: input.status,
  }
  const query = input.id
    ? client.from('coding_exercises').update(values).eq('id', input.id)
    : client.from('coding_exercises').insert({ ...values, created_by: input.createdBy })
  const result = await query.select('id').maybeSingle()
  if (result.error) throw result.error
  if (!result.data) throw new Error('The coding exercise was not saved.')
}

export async function saveCodingSubmissionDraft(input: {
  submissionId: string | null
  exerciseId: string
  studentId: string
  sourceCode: string
  notes: string
}): Promise<string> {
  const client = requireClient()
  const query = input.submissionId
    ? client
        .from('coding_exercise_submissions')
        .update({ source_code: input.sourceCode, notes: input.notes, status: 'draft' })
        .eq('id', input.submissionId)
        .eq('student_id', input.studentId)
    : client
        .from('coding_exercise_submissions')
        .insert({
          exercise_id: input.exerciseId,
          student_id: input.studentId,
          source_code: input.sourceCode,
          notes: input.notes,
          status: 'draft',
        })
  const result = await query.select('id').maybeSingle()
  if (result.error) throw result.error
  if (!result.data || typeof result.data.id !== 'string') {
    throw new Error('The coding draft could not be saved.')
  }
  return result.data.id
}

export async function submitCodingExercise(input: {
  submissionId: string
  studentId: string
  sourceCode: string
  notes: string
}): Promise<void> {
  const result = await requireClient()
    .from('coding_exercise_submissions')
    .update({
      source_code: input.sourceCode,
      notes: input.notes,
      status: 'submitted',
    })
    .eq('id', input.submissionId)
    .eq('student_id', input.studentId)
    .select('id')
    .maybeSingle()
  if (result.error) throw result.error
  if (!result.data) throw new Error('The submission could not be submitted.')
}

export async function reviewCodingExerciseSubmission(input: {
  submissionId: string
  status: 'graded' | 'returned'
  marks: number | null
  feedback: string
}): Promise<void> {
  const result = await requireClient().rpc('grade_coding_exercise_submission', {
    p_submission_id: input.submissionId,
    p_status: input.status,
    p_marks: input.marks,
    p_feedback: input.feedback,
  })
  if (result.error) throw result.error
}
