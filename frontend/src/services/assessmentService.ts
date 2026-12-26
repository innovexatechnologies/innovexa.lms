import { supabase, type PortalRole } from '../lib/supabase'

export type AssessmentType = 'assignment' | 'project' | 'quiz' | 'test'
export type AssessmentMode = 'file' | 'online'
export type AssessmentStatus = 'draft' | 'published' | 'closed'
export type SubmissionStatus = 'draft' | 'submitted' | 'expired' | 'graded' | 'returned'

export interface AssessmentBatch {
  id: string
  title: string
  category: string
  pendingCount: number
}

export interface AssessmentRecord {
  id: string
  batch_id: string
  type: AssessmentType
  mode: AssessmentMode
  title: string
  description: string
  due_at: string | null
  duration_mins: number | null
  allow_late_submission: boolean
  late_until: string | null
  strict_deadline: boolean
  allow_reattempt: boolean
  total_marks: number
  passing_marks: number
  status: AssessmentStatus
}

export interface AssessmentSubmission {
  id: string
  assessment_id: string
  student_id: string
  attempt_number: number
  status: SubmissionStatus
  file_path: string | null
  submitted_at: string | null
  attempt_started_at: string | null
  attempt_ends_at: string | null
  is_late: boolean
  late_by_minutes: number
  auto_score: number | null
  manual_score: number | null
  total_score: number | null
  feedback: string | null
  student: { full_name: string; email: string; unique_code: string | null } | null
}

export interface AssessmentQuestion {
  id: string
  type: 'mcq' | 'true_false' | 'short_answer'
  prompt: string
  options: string[]
  points: number
}

export interface AssessmentQuestionDraft {
  type: 'mcq' | 'true_false' | 'short_answer'
  prompt: string
  options: string[]
  correctOption: string
  points: number
}

export interface BatchWeights {
  assignment_weight: number
  project_weight: number
  quiz_weight: number
  test_weight: number
}

export interface BatchResult {
  id: string
  batch_id: string
  student_id: string
  assignment_score: number
  project_score: number
  quiz_score: number
  test_score: number
  final_percentage: number
  grade: string | null
  missing_count: number
  ungraded_count: number
  late_count: number
  published: boolean
  published_at: string | null
  student: { full_name: string; email: string; unique_code: string | null } | null
}

export interface BatchPublishSummary {
  resultCount: number
  missingCount: number
  ungradedCount: number
}

export interface CrossCourseGradebookResult {
  id: string
  student_id: string
  final_percentage: number
  grade: string | null
  published: boolean
  course: { title: string; credit_hours: number | null } | null
  student: { full_name: string; unique_code: string | null } | null
}

export interface AssessmentAudit {
  id: string
  assessment_id: string | null
  submission_id: string | null
  actor_id: string | null
  action: string
  details: Record<string, unknown>
  created_at: string
}

type Row = Record<string, unknown>

function isRow(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function rowsFrom(value: unknown): Row[] {
  return Array.isArray(value) ? value.filter(isRow) : []
}

function relationRow(value: unknown): Row | null {
  if (isRow(value)) return value
  return Array.isArray(value) && isRow(value[0]) ? value[0] : null
}

function relation(value: unknown): { full_name: string; email: string; unique_code: string | null } | null {
  if (!isRow(value)) return null
  if (
    typeof value.full_name !== 'string' ||
    typeof value.email !== 'string' ||
    (typeof value.unique_code !== 'string' && value.unique_code !== null)
  ) return null
  return {
    full_name: value.full_name,
    email: value.email,
    unique_code: value.unique_code,
  }
}

function requireClient() {
  if (!supabase) throw new Error('Supabase is not configured.')
  return supabase
}

function parseAssessment(row: Row): AssessmentRecord | null {
  if (
    typeof row.id !== 'string' ||
    typeof row.batch_id !== 'string' ||
    !isAssessmentType(row.type) ||
    !isAssessmentMode(row.mode) ||
    typeof row.title !== 'string' ||
    typeof row.description !== 'string' ||
    !isAssessmentStatus(row.status) ||
    typeof row.total_marks !== 'number' ||
    typeof row.passing_marks !== 'number' ||
    typeof row.allow_late_submission !== 'boolean' ||
    typeof row.strict_deadline !== 'boolean' ||
    typeof row.allow_reattempt !== 'boolean'
  ) return null
  return {
    id: row.id,
    batch_id: row.batch_id,
    type: row.type,
    mode: row.mode,
    title: row.title,
    description: row.description,
    due_at: typeof row.due_at === 'string' ? row.due_at : null,
    duration_mins: typeof row.duration_mins === 'number' ? row.duration_mins : null,
    allow_late_submission: row.allow_late_submission,
    late_until: typeof row.late_until === 'string' ? row.late_until : null,
    strict_deadline: row.strict_deadline,
    allow_reattempt: row.allow_reattempt,
    total_marks: row.total_marks,
    passing_marks: row.passing_marks,
    status: row.status,
  }
}

function isAssessmentType(value: unknown): value is AssessmentType {
  return value === 'assignment' || value === 'project' || value === 'quiz' || value === 'test'
}

function isAssessmentMode(value: unknown): value is AssessmentMode {
  return value === 'file' || value === 'online'
}

function isAssessmentStatus(value: unknown): value is AssessmentStatus {
  return value === 'draft' || value === 'published' || value === 'closed'
}

function isSubmissionStatus(value: unknown): value is SubmissionStatus {
  return value === 'draft' || value === 'submitted' || value === 'expired'
    || value === 'graded' || value === 'returned'
}

export async function loadAssessmentBatches(
  role: PortalRole,
  userId: string,
): Promise<AssessmentBatch[]> {
  const client = requireClient()
  let courseIds: string[] | null = null
  if (role === 'student') {
    const enrollmentResult = await client
      .from('enrollments')
      .select('course_id')
      .eq('student_id', userId)
      .eq('status', 'approved')
    if (enrollmentResult.error) throw enrollmentResult.error
    courseIds = rowsFrom(enrollmentResult.data).flatMap((row) =>
      typeof row.course_id === 'string' ? [row.course_id] : [],
    )
    if (!courseIds.length) return []
  }

  let query = client
    .from('courses')
    .select('id, title, category:course_categories(name)')
    .order('title')
  if (role === 'teacher') query = query.eq('teacher_id', userId)
  if (courseIds) query = query.in('id', courseIds)
  const courseResult = await query
  if (courseResult.error) throw courseResult.error

  const batches = rowsFrom(courseResult.data).flatMap((row) => {
    if (typeof row.id !== 'string' || typeof row.title !== 'string') return []
    const category = isRow(row.category) && typeof row.category.name === 'string'
      ? row.category.name
      : 'Course'
    return [{ id: row.id, title: row.title, category, pendingCount: 0 }]
  })

  if (!batches.length) return []
  const pending = await loadBatchPendingCounts(role, batches.map((batch) => batch.id))
  return batches.map((batch) => ({ ...batch, pendingCount: pending[batch.id] ?? 0 }))
}

async function loadBatchPendingCounts(
  role: PortalRole,
  batchIds: string[],
): Promise<Record<string, number>> {
  const client = requireClient()
  if (role === 'student') {
    const result = await client
      .from('assessments')
      .select('batch_id')
      .in('batch_id', batchIds)
      .eq('status', 'published')
    if (result.error) throw result.error
    const counts: Record<string, number> = {}
    for (const row of rowsFrom(result.data)) {
      if (typeof row.batch_id === 'string') {
        counts[row.batch_id] = (counts[row.batch_id] ?? 0) + 1
      }
    }
    return counts
  }

  const result = await client
    .from('assessment_submissions')
    .select('assessment:assessments!inner(batch_id)')
    .in('assessment.batch_id', batchIds)
    .in('status', ['submitted', 'expired'])
  if (result.error) throw result.error
  const counts: Record<string, number> = {}
  for (const row of rowsFrom(result.data)) {
    const assessment = isRow(row.assessment) ? row.assessment : null
    if (assessment && typeof assessment.batch_id === 'string') {
      counts[assessment.batch_id] = (counts[assessment.batch_id] ?? 0) + 1
    }
  }
  return counts
}

export async function loadAssessments(
  batchId: string,
  type: AssessmentType,
): Promise<AssessmentRecord[]> {
  const client = requireClient()
  const result = await client
    .from('assessments')
    .select(`
      id,batch_id,type,mode,title,description,due_at,duration_mins,
      allow_late_submission,late_until,strict_deadline,allow_reattempt,
      total_marks,passing_marks,status
    `)
    .eq('batch_id', batchId)
    .eq('type', type)
    .order('due_at', { ascending: true, nullsFirst: false })
  if (result.error) throw result.error
  return rowsFrom(result.data).flatMap((row) => {
    const assessment = parseAssessment(row)
    return assessment ? [assessment] : []
  })
}

export async function loadSubmissions(batchId: string): Promise<AssessmentSubmission[]> {
  const client = requireClient()
  const result = await client
    .from('assessment_submissions')
    .select(`
      id,assessment_id,student_id,attempt_number,status,file_path,
      submitted_at,attempt_started_at,attempt_ends_at,is_late,
      late_by_minutes,auto_score,manual_score,total_score,feedback,
      student:profiles!assessment_submissions_student_id_fkey(full_name,email,unique_code),
      assessment:assessments!inner(batch_id)
    `)
    .eq('assessment.batch_id', batchId)
    .order('submitted_at', { ascending: false })
  if (result.error) throw result.error
  return rowsFrom(result.data).flatMap((row) => {
    if (
      typeof row.id !== 'string' ||
      typeof row.assessment_id !== 'string' ||
      typeof row.student_id !== 'string' ||
      typeof row.attempt_number !== 'number' ||
      !isSubmissionStatus(row.status)
    ) return []
    return [{
      id: row.id,
      assessment_id: row.assessment_id,
      student_id: row.student_id,
      attempt_number: row.attempt_number,
      status: row.status,
      file_path: typeof row.file_path === 'string' ? row.file_path : null,
      submitted_at: typeof row.submitted_at === 'string' ? row.submitted_at : null,
      attempt_started_at: typeof row.attempt_started_at === 'string' ? row.attempt_started_at : null,
      attempt_ends_at: typeof row.attempt_ends_at === 'string' ? row.attempt_ends_at : null,
      is_late: row.is_late === true,
      late_by_minutes: typeof row.late_by_minutes === 'number' ? row.late_by_minutes : 0,
      auto_score: typeof row.auto_score === 'number' ? row.auto_score : null,
      manual_score: typeof row.manual_score === 'number' ? row.manual_score : null,
      total_score: typeof row.total_score === 'number' ? row.total_score : null,
      feedback: typeof row.feedback === 'string' ? row.feedback : null,
      student: relation(row.student),
    }]
  })
}

export async function createAssessment(input: {
  batchId: string
  type: AssessmentType
  mode: AssessmentMode
  title: string
  description: string
  dueAt: string | null
  durationMins: number | null
  allowLate: boolean
  lateUntil: string | null
  strictDeadline: boolean
  allowReattempt: boolean
  totalMarks: number
  passingMarks: number
  createdBy: string
}) {
  const client = requireClient()
  const result = await client
    .from('assessments')
    .insert({
      batch_id: input.batchId,
      type: input.type,
      mode: input.mode,
      title: input.title,
      description: input.description,
      due_at: input.dueAt,
      duration_mins: input.durationMins,
      allow_late_submission: input.allowLate,
      late_until: input.lateUntil,
      strict_deadline: input.strictDeadline,
      allow_reattempt: input.allowReattempt,
      total_marks: input.totalMarks,
      passing_marks: input.passingMarks,
      status: 'published',
      created_by: input.createdBy,
      published_at: new Date().toISOString(),
    })
    .select('id')
    .single()
  if (result.error) throw result.error
  return result.data.id as string
}

export async function createAssessmentQuestions(
  assessmentId: string,
  questions: AssessmentQuestionDraft[],
) {
  const client = requireClient()
  const result = await client
    .from('assessment_questions')
    .insert(questions.map((question, position) => ({
      assessment_id: assessmentId,
      question_type: question.type,
      prompt: question.prompt,
      options: question.options,
      correct_option: question.type === 'short_answer' ? question.correctOption : question.correctOption,
      points: question.points,
      position,
    })))
  if (result.error) throw result.error
}

export async function deleteAssessment(assessmentId: string) {
  const client = requireClient()
  const result = await client
    .from('assessments')
    .delete()
    .eq('id', assessmentId)
  if (result.error) throw result.error
}

export async function submitFileAssessment(input: {
  assessmentId: string
  batchId: string
  studentId: string
  file: File
  textResponse?: string
}) {
  const client = requireClient()
  const safeName = input.file.name.replace(/[^a-zA-Z0-9._-]/g, '_')
  const path = `${input.batchId}/${input.assessmentId}/${input.studentId}/${crypto.randomUUID()}-${safeName}`
  const upload = await client.storage
    .from('assessment-submissions')
    .upload(path, input.file, { contentType: input.file.type, upsert: false })
  if (upload.error) throw upload.error
  const rpc = await client.rpc('submit_assessment_submission', {
    p_assessment_id: input.assessmentId,
    p_file_path: path,
    p_text_response: input.textResponse ?? null,
  })
  if (rpc.error) {
    await client.storage.from('assessment-submissions').remove([path])
    throw rpc.error
  }
  return rpc.data as string
}

export async function startAssessmentAttempt(assessmentId: string) {
  const client = requireClient()
  const result = await client.rpc('start_assessment_attempt', {
    p_assessment_id: assessmentId,
  })
  if (result.error) throw result.error
  return result.data as string
}

export async function loadAttempt(submissionId: string) {
  const client = requireClient()
  const result = await client
    .from('assessment_submissions')
    .select('id,attempt_started_at,attempt_ends_at,status')
    .eq('id', submissionId)
    .maybeSingle()
  if (result.error) throw result.error
  return isRow(result.data) ? result.data : null
}

export async function loadAssessmentQuestions(assessmentId: string): Promise<AssessmentQuestion[]> {
  const client = requireClient()
  const result = await client.rpc('get_assessment_questions', {
    p_assessment_id: assessmentId,
  })
  if (result.error) throw result.error
  return rowsFrom(result.data).flatMap((row) => {
    if (
      typeof row.question_id !== 'string' ||
      typeof row.prompt !== 'string' ||
      typeof row.question_type !== 'string' ||
      !['mcq', 'true_false', 'short_answer'].includes(row.question_type) ||
      typeof row.points !== 'number'
    ) return []
    const options = Array.isArray(row.options)
      ? row.options.filter((option): option is string => typeof option === 'string')
      : []
    return [{
      id: row.question_id,
      type: row.question_type as AssessmentQuestion['type'],
      prompt: row.prompt,
      options,
      points: row.points,
    }]
  })
}

export async function saveAssessmentAnswer(
  submissionId: string,
  questionId: string,
  answer: string,
) {
  const client = requireClient()
  const result = await client
    .from('assessment_answers')
    .upsert({
      submission_id: submissionId,
      question_id: questionId,
      answer,
    }, { onConflict: 'submission_id,question_id' })
  if (result.error) throw result.error
}

export async function submitAssessmentAttempt(submissionId: string) {
  const client = requireClient()
  const result = await client.rpc('submit_assessment_attempt', {
    p_submission_id: submissionId,
  })
  if (result.error) throw result.error
  return result.data as number
}

export async function createSubmissionSignedUrl(filePath: string) {
  const client = requireClient()
  const result = await client.storage
    .from('assessment-submissions')
    .createSignedUrl(filePath, 60)
  if (result.error) throw result.error
  return result.data.signedUrl
}

export async function gradeSubmission(
  submissionId: string,
  score: number,
  feedback: string,
) {
  const client = requireClient()
  const result = await client.rpc('grade_assessment_submission', {
    p_submission_id: submissionId,
    p_score: score,
    p_feedback: feedback || null,
  })
  if (result.error) throw result.error
}

export async function loadBatchResults(batchId: string): Promise<BatchResult[]> {
  const client = requireClient()
  const result = await client
    .from('batch_results')
    .select(`
      id,batch_id,student_id,assignment_score,project_score,quiz_score,test_score,
      final_percentage,grade,missing_count,ungraded_count,late_count,published,published_at,
      student:profiles!batch_results_student_id_fkey(full_name,email,unique_code)
    `)
    .eq('batch_id', batchId)
    .order('final_percentage', { ascending: false })
  if (result.error) throw result.error
  return rowsFrom(result.data).flatMap((row) => {
    if (
      typeof row.id !== 'string' ||
      typeof row.batch_id !== 'string' ||
      typeof row.student_id !== 'string' ||
      typeof row.final_percentage !== 'number'
    ) return []
    return [{
      id: row.id,
      batch_id: row.batch_id,
      student_id: row.student_id,
      assignment_score: typeof row.assignment_score === 'number' ? row.assignment_score : 0,
      project_score: typeof row.project_score === 'number' ? row.project_score : 0,
      quiz_score: typeof row.quiz_score === 'number' ? row.quiz_score : 0,
      test_score: typeof row.test_score === 'number' ? row.test_score : 0,
      final_percentage: row.final_percentage,
      grade: typeof row.grade === 'string' ? row.grade : null,
      missing_count: typeof row.missing_count === 'number' ? row.missing_count : 0,
      ungraded_count: typeof row.ungraded_count === 'number' ? row.ungraded_count : 0,
      late_count: typeof row.late_count === 'number' ? row.late_count : 0,
      published: row.published === true,
      published_at: typeof row.published_at === 'string' ? row.published_at : null,
      student: relation(row.student),
    }]
  })
}

export async function loadBatchPublishSummary(
  batchId: string,
): Promise<BatchPublishSummary> {
  const client = requireClient()
  const result = await client
    .from('batch_results')
    .select('missing_count,ungraded_count')
    .eq('batch_id', batchId)
  if (result.error) throw result.error

  return rowsFrom(result.data).reduce<BatchPublishSummary>(
    (summary, row) => ({
      resultCount: summary.resultCount + 1,
      missingCount: summary.missingCount
        + (typeof row.missing_count === 'number' ? row.missing_count : 0),
      ungradedCount: summary.ungradedCount
        + (typeof row.ungraded_count === 'number' ? row.ungraded_count : 0),
    }),
    { resultCount: 0, missingCount: 0, ungradedCount: 0 },
  )
}

export async function loadCrossCourseGradebook(): Promise<CrossCourseGradebookResult[]> {
  const client = requireClient()
  const result = await client
    .from('batch_results')
    .select(`
      id,student_id,final_percentage,grade,published,
      course:courses!batch_results_batch_id_fkey(title,credit_hours),
      student:profiles!batch_results_student_id_fkey(full_name,unique_code)
    `)
    .order('student_id')
    .order('batch_id')
  if (result.error) throw result.error
  return rowsFrom(result.data).flatMap((row) => {
    if (
      typeof row.id !== 'string'
      || typeof row.student_id !== 'string'
      || typeof row.final_percentage !== 'number'
      || typeof row.published !== 'boolean'
    ) return []
    const courseRow = relationRow(row.course)
    const studentRow = relationRow(row.student)
    return [{
      id: row.id,
      student_id: row.student_id,
      final_percentage: row.final_percentage,
      grade: typeof row.grade === 'string' ? row.grade : null,
      published: row.published,
      course: courseRow && typeof courseRow.title === 'string'
        ? {
            title: courseRow.title,
            credit_hours: typeof courseRow.credit_hours === 'number'
              ? courseRow.credit_hours
              : null,
          }
        : null,
      student: studentRow && typeof studentRow.full_name === 'string'
        ? {
            full_name: studentRow.full_name,
            unique_code: typeof studentRow.unique_code === 'string'
              ? studentRow.unique_code
              : null,
          }
        : null,
    }]
  })
}

export async function calculateBatchResults(batchId: string) {
  const client = requireClient()
  const result = await client.rpc('calculate_batch_results', { p_batch_id: batchId })
  if (result.error) throw result.error
  return result.data as number
}

export async function publishBatchResults(batchId: string) {
  const client = requireClient()
  const result = await client.rpc('publish_batch_results', { p_batch_id: batchId })
  if (result.error) throw result.error
  return result.data as number
}

export async function loadBatchWeights(batchId: string): Promise<BatchWeights> {
  const client = requireClient()
  const result = await client
    .from('batch_grading_weights')
    .select('assignment_weight,project_weight,quiz_weight,test_weight')
    .eq('batch_id', batchId)
    .maybeSingle()
  if (result.error) throw result.error
  if (!isRow(result.data)) {
    return {
      assignment_weight: 20,
      project_weight: 20,
      quiz_weight: 30,
      test_weight: 30,
    }
  }
  return {
    assignment_weight: typeof result.data.assignment_weight === 'number'
      ? result.data.assignment_weight : 20,
    project_weight: typeof result.data.project_weight === 'number'
      ? result.data.project_weight : 20,
    quiz_weight: typeof result.data.quiz_weight === 'number'
      ? result.data.quiz_weight : 30,
    test_weight: typeof result.data.test_weight === 'number'
      ? result.data.test_weight : 30,
  }
}

export async function saveBatchWeights(batchId: string, weights: BatchWeights, updatedBy: string) {
  const client = requireClient()
  const result = await client
    .from('batch_grading_weights')
    .upsert({
      batch_id: batchId,
      ...weights,
      updated_by: updatedBy,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'batch_id' })
  if (result.error) throw result.error
}

export async function loadAssessmentAudit(batchId: string): Promise<AssessmentAudit[]> {
  const client = requireClient()
  const result = await client
    .from('assessment_audit_logs')
    .select(`
      id,assessment_id,submission_id,actor_id,action,details,created_at,
      assessment:assessments!inner(batch_id)
    `)
    .eq('assessment.batch_id', batchId)
    .order('created_at', { ascending: false })
  if (result.error) throw result.error
  return rowsFrom(result.data).flatMap((row) => {
    if (
      typeof row.id !== 'string' ||
      typeof row.action !== 'string' ||
      typeof row.created_at !== 'string'
    ) return []
    return [{
      id: row.id,
      assessment_id: typeof row.assessment_id === 'string' ? row.assessment_id : null,
      submission_id: typeof row.submission_id === 'string' ? row.submission_id : null,
      actor_id: typeof row.actor_id === 'string' ? row.actor_id : null,
      action: row.action,
      details: isRow(row.details) ? row.details : {},
      created_at: row.created_at,
    }]
  })
}
