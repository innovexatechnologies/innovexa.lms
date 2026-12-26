import { supabase } from '../lib/supabase'
import { isAttendanceDate } from '../utils/attendanceDates'
import type {
  StudentAttendanceSummary,
  StudentLeaveRequest,
  StudentLeaveStatus,
  StudentLeaveType,
} from '../types/studentLeave'

type Row = Record<string, unknown>
type PageResult = { data: unknown; error: { message: string } | null }
const PAGE_SIZE = 500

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

function requiredString(row: Row, key: string, recordName: string): string {
  const value = row[key]
  if (typeof value !== 'string') throw new Error(`${recordName} is incomplete (${key}).`)
  return value
}

function nullableString(row: Row, key: string, recordName: string): string | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') throw new Error(`${recordName} is incomplete (${key}).`)
  return value
}

function isLeaveType(value: unknown): value is StudentLeaveType {
  return value === 'sick' || value === 'personal' || value === 'emergency' || value === 'other'
}

function isLeaveStatus(value: unknown): value is StudentLeaveStatus {
  return value === 'pending' || value === 'approved' || value === 'rejected'
}

function parseLeave(row: Row): StudentLeaveRequest {
  const student = relation(row.student)
  const reviewer = relation(row.reviewer)
  const quotaOverrideAdmin = relation(row.quota_override_admin)
  if (!isLeaveType(row.leave_type) || !isLeaveStatus(row.status)) {
    throw new Error('A Student leave record has an invalid type or status.')
  }
  return {
    id: requiredString(row, 'id', 'Student leave request'),
    studentId: requiredString(row, 'student_id', 'Student leave request'),
    studentName: typeof student?.full_name === 'string' ? student.full_name : 'Student',
    studentEmail: typeof student?.email === 'string' ? student.email : null,
    studentUniqueCode: typeof student?.unique_code === 'string' ? student.unique_code : null,
    startDate: requiredString(row, 'start_date', 'Student leave request'),
    endDate: requiredString(row, 'end_date', 'Student leave request'),
    leaveType: row.leave_type,
    reason: requiredString(row, 'reason', 'Student leave request'),
    status: row.status,
    reviewNote: nullableString(row, 'review_note', 'Student leave request'),
    reviewedByName: typeof reviewer?.full_name === 'string' ? reviewer.full_name : null,
    reviewedAt: nullableString(row, 'reviewed_at', 'Student leave request'),
    quotaOverrideReason: nullableString(row, 'quota_override_reason', 'Student leave request'),
    quotaOverrideByName: typeof quotaOverrideAdmin?.full_name === 'string' ? quotaOverrideAdmin.full_name : null,
    quotaOverrideAt: nullableString(row, 'quota_override_at', 'Student leave request'),
    createdAt: requiredString(row, 'created_at', 'Student leave request'),
  }
}

function parseSummary(row: Row): StudentAttendanceSummary {
  const percentage = row.attendance_percentage
  if (percentage !== null && percentage !== undefined
      && (typeof percentage !== 'number' || !Number.isFinite(percentage))) {
    throw new Error('A Student attendance summary has an invalid percentage.')
  }
  const courseId = row.course_id
  if (courseId !== null && typeof courseId !== 'string') {
    throw new Error('A Student attendance summary has an invalid course.')
  }
  return {
    studentId: requiredString(row, 'student_id', 'Student attendance summary'),
    studentName: requiredString(row, 'student_name', 'Student attendance summary'),
    studentUniqueCode: nullableString(row, 'student_unique_code', 'Student attendance summary'),
    courseId,
    courseTitle: requiredString(row, 'course_title', 'Student attendance summary'),
    totalClasses: requiredNumber(row, 'total_classes', 'Student attendance summary'),
    presentCount: requiredNumber(row, 'present_count', 'Student attendance summary'),
    lateCount: requiredNumber(row, 'late_count', 'Student attendance summary'),
    absentCount: requiredNumber(row, 'absent_count', 'Student attendance summary'),
    approvedLeaveDays: requiredNumber(row, 'approved_leave_days', 'Student attendance summary'),
    attendancePercentage: percentage === null || percentage === undefined ? null : percentage,
  }
}

function requiredNumber(row: Row, key: string, recordName: string): number {
  const value = row[key]
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${recordName} is incomplete (${key}).`)
  }
  return value
}

async function loadAllPages(
  loadPage: (from: number, to: number) => PromiseLike<PageResult>,
): Promise<Row[]> {
  const rows: Row[] = []
  for (let from = 0; ; from += PAGE_SIZE) {
    const result = await loadPage(from, from + PAGE_SIZE - 1)
    if (result.error) throw result.error
    const page = rowsFrom(result.data)
    rows.push(...page)
    if (page.length < PAGE_SIZE) return rows
  }
}

function parseRpcRow(value: unknown, name: string): Row {
  const row = Array.isArray(value) ? value.find(isRow) : value
  if (!isRow(row)) throw new Error(`${name} was not returned by the database.`)
  return row
}

export async function submitStudentLeaveRequest(input: {
  studentId: string
  startDate: string
  endDate: string
  leaveType: StudentLeaveType
  reason: string
}): Promise<void> {
  if (!isAttendanceDate(input.startDate) || !isAttendanceDate(input.endDate)) {
    throw new Error('Choose valid leave start and end dates.')
  }
  if (input.endDate < input.startDate) {
    throw new Error('Leave end date must be on or after the start date.')
  }
  const reason = input.reason.trim()
  if (reason.length < 2 || reason.length > 2000) {
    throw new Error('Enter a reason of 2 to 2000 characters.')
  }
  const result = await requireClient()
    .from('student_leaves')
    .insert({
      student_id: input.studentId,
      start_date: input.startDate,
      end_date: input.endDate,
      leave_type: input.leaveType,
      reason,
    })
    .select('id')
    .single()
  if (result.error) {
    if (result.error.code === '23P01') {
      throw new Error('A pending or approved leave request already overlaps these dates.')
    }
    throw result.error
  }
  if (typeof result.data?.id !== 'string') {
    throw new Error('The leave request was not returned after saving.')
  }
}

export async function loadStudentLeaveHistory(studentId: string): Promise<StudentLeaveRequest[]> {
  const result = await loadAllPages((from, to) =>
    requireClient()
      .from('student_leaves')
      .select('id,student_id,start_date,end_date,leave_type,reason,status,review_note,reviewed_at,created_at,quota_override_reason,quota_override_at,reviewer:profiles!student_leaves_reviewed_by_fkey(full_name),quota_override_admin:profiles!student_leaves_quota_override_by_fkey(full_name)')
      .eq('student_id', studentId)
      .order('created_at', { ascending: false })
      .range(from, to),
  )
  return result.map(parseLeave)
}

export async function loadReviewableStudentLeaves(
  status: StudentLeaveStatus | 'all' = 'pending',
): Promise<StudentLeaveRequest[]> {
  const client = requireClient()
  const result = await loadAllPages((from, to) => {
    let query = client
      .from('student_leaves')
      .select('id,student_id,start_date,end_date,leave_type,reason,status,review_note,reviewed_at,created_at,quota_override_reason,quota_override_at,student:profiles!student_leaves_student_id_fkey(full_name,email,unique_code),reviewer:profiles!student_leaves_reviewed_by_fkey(full_name),quota_override_admin:profiles!student_leaves_quota_override_by_fkey(full_name)')
      .order('created_at', { ascending: false })
      .range(from, to)
    if (status !== 'all') query = query.eq('status', status)
    return query
  })
  return result.map(parseLeave)
}

export async function reviewStudentLeave(input: {
  leaveId: string
  decision: Extract<StudentLeaveStatus, 'approved' | 'rejected'>
  reviewNote: string
  allowQuotaOverride?: boolean
  quotaOverrideReason?: string
}): Promise<void> {
  const reviewNote = input.reviewNote.trim()
  const quotaOverrideReason = input.quotaOverrideReason?.trim() ?? ''
  if (reviewNote.length > 1000) throw new Error('Review notes must be 1000 characters or fewer.')
  if (quotaOverrideReason.length > 1000) throw new Error('Quota override reasons must be 1000 characters or fewer.')
  const result = await requireClient().rpc('review_student_leave', {
    p_leave_id: input.leaveId,
    p_decision: input.decision,
    p_review_note: reviewNote || null,
    p_allow_quota_override: input.allowQuotaOverride ?? false,
    p_quota_override_reason: quotaOverrideReason || null,
  })
  if (result.error) throw result.error
  parseLeave(parseRpcRow(result.data, 'The reviewed leave request'))
}

export async function loadStudentAttendanceSummaries(filters: {
  studentId?: string
  courseId?: string
} = {}): Promise<StudentAttendanceSummary[]> {
  const client = requireClient()
  const result = await loadAllPages((from, to) => {
    let query = client
      .from('student_attendance_summary')
      .select('student_id,student_name,student_unique_code,course_id,course_title,total_classes,present_count,late_count,absent_count,approved_leave_days,attendance_percentage')
      .order('course_title')
      .range(from, to)
    if (filters.studentId) query = query.eq('student_id', filters.studentId)
    if (filters.courseId) query = query.eq('course_id', filters.courseId)
    return query
  })
  return result.map(parseSummary)
}

export async function loadApprovedStudentLeaveIds(
  courseId: string,
  attendanceDate: string,
  studentIds: string[],
): Promise<string[]> {
  if (!isAttendanceDate(attendanceDate)) throw new Error('Choose a valid attendance date.')
  if (!studentIds.length) return []
  const client = requireClient()
  const enrollmentResult = await client
    .from('enrollments')
    .select('student_id')
    .eq('course_id', courseId)
    .eq('status', 'approved')
    .in('student_id', studentIds)
  if (enrollmentResult.error) throw enrollmentResult.error
  const enrolledStudentIds = [...new Set(rowsFrom(enrollmentResult.data).flatMap((row) =>
    typeof row.student_id === 'string' ? [row.student_id] : [],
  ))]
  if (!enrolledStudentIds.length) return []
  const result = await client
    .from('student_leaves')
    .select('student_id')
    .eq('status', 'approved')
    .lte('start_date', attendanceDate)
    .gte('end_date', attendanceDate)
    .in('student_id', enrolledStudentIds)
  if (result.error) throw result.error
  return [...new Set(rowsFrom(result.data).flatMap((row) =>
    typeof row.student_id === 'string' ? [row.student_id] : [],
  ))]
}
