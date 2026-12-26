import { supabase } from '../lib/supabase'
import { isAttendanceDate } from '../utils/attendanceDates'
import type { TeacherLeave, TeacherLeaveStatus } from '../types/teacherAttendance'

export type LeaveQuotaRole = 'student' | 'teacher'

export interface MonthlyLeaveQuota {
  role: LeaveQuotaRole
  monthlyDays: number
  updatedAt: string | null
}

export interface LeaveQuotaPerson {
  id: string
  fullName: string
  uniqueCode: string | null
}

export interface MonthlyLeaveBalance extends LeaveQuotaPerson {
  usedDays: number
  remainingDays: number
  overQuota: boolean
}

type Row = Record<string, unknown>
type PageResult = { data: unknown; error: { message: string } | null }
const PAGE_SIZE = 500

function isRow(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function rowsFrom(value: unknown): Row[] {
  return Array.isArray(value) ? value.filter(isRow) : []
}

function requireClient() {
  if (!supabase) throw new Error('Supabase is not configured.')
  return supabase
}

function nullableString(row: Row, key: string): string | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') throw new Error(`A Teacher leave record is invalid (${key}).`)
  return value
}

export function leaveDaysInMonth(startDate: string, endDate: string, month: string): number {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('Choose a valid month.')
  const monthStart = new Date(`${month}-01T00:00:00Z`)
  if (Number.isNaN(monthStart.getTime())) throw new Error('Choose a valid month.')
  const monthEnd = new Date(Date.UTC(
    monthStart.getUTCFullYear(),
    monthStart.getUTCMonth() + 1,
    0,
  ))
  const rangeStart = new Date(`${startDate}T00:00:00Z`)
  const rangeEnd = new Date(`${endDate}T00:00:00Z`)
  if (Number.isNaN(rangeStart.getTime()) || Number.isNaN(rangeEnd.getTime())) {
    throw new Error('A leave request contains an invalid date.')
  }
  const overlapStart = Math.max(rangeStart.getTime(), monthStart.getTime())
  const overlapEnd = Math.min(rangeEnd.getTime(), monthEnd.getTime())
  return overlapStart > overlapEnd
    ? 0
    : Math.floor((overlapEnd - overlapStart) / 86_400_000) + 1
}

function parseQuota(row: Row): MonthlyLeaveQuota {
  if ((row.role !== 'student' && row.role !== 'teacher')
      || typeof row.monthly_days !== 'number'
      || !Number.isInteger(row.monthly_days)
      || row.monthly_days < 0
      || row.monthly_days > 31) {
    throw new Error('A monthly leave quota is invalid.')
  }
  return {
    role: row.role,
    monthlyDays: row.monthly_days,
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : null,
  }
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

export async function loadMonthlyLeaveQuotas(): Promise<Record<LeaveQuotaRole, MonthlyLeaveQuota>> {
  const result = await requireClient()
    .from('leave_monthly_quotas')
    .select('role,monthly_days,updated_at')
    .in('role', ['student', 'teacher'])
  if (result.error) throw result.error

  const quotas: Partial<Record<LeaveQuotaRole, MonthlyLeaveQuota>> = {}
  for (const row of rowsFrom(result.data)) {
    const quota = parseQuota(row)
    quotas[quota.role] = quota
  }
  if (!quotas.student || !quotas.teacher) {
    throw new Error('Monthly Student and Teacher leave quotas are missing. Run the quota migration in Supabase.')
  }
  return { student: quotas.student, teacher: quotas.teacher }
}

export async function saveMonthlyLeaveQuota(
  role: LeaveQuotaRole,
  monthlyDays: number,
): Promise<MonthlyLeaveQuota> {
  if (!Number.isInteger(monthlyDays) || monthlyDays < 0 || monthlyDays > 31) {
    throw new Error('Monthly quota must be a whole number from 0 to 31 days.')
  }
  const client = requireClient()
  const actor = await client.auth.getUser()
  if (actor.error) throw actor.error
  if (!actor.data.user) throw new Error('Sign in again before changing leave quotas.')

  const result = await client
    .from('leave_monthly_quotas')
    .upsert({
      role,
      monthly_days: monthlyDays,
      updated_by: actor.data.user.id,
    }, { onConflict: 'role' })
    .select('role,monthly_days,updated_at')
    .single()
  if (result.error) throw result.error
  if (!isRow(result.data)) throw new Error('The monthly leave quota was not returned after saving.')
  return parseQuota(result.data)
}

export async function loadApprovedLeaveStudents(): Promise<LeaveQuotaPerson[]> {
  const result = await loadAllPages((from, to) =>
    requireClient()
      .from('profiles')
      .select('id,full_name,unique_code')
      .eq('role', 'student')
      .eq('approval_status', 'approved')
      .order('full_name')
      .range(from, to),
  )
  return result.map((row) => {
    if (typeof row.id !== 'string' || typeof row.full_name !== 'string') {
      throw new Error('An approved Student profile is incomplete.')
    }
    return {
      id: row.id,
      fullName: row.full_name,
      uniqueCode: typeof row.unique_code === 'string' ? row.unique_code : null,
    }
  })
}

export async function loadMonthlyLeaveBalances(
  role: LeaveQuotaRole,
  month: string,
  monthlyQuota: number,
): Promise<MonthlyLeaveBalance[]> {
  if (!Number.isInteger(monthlyQuota) || monthlyQuota < 0 || monthlyQuota > 31) {
    throw new Error('Monthly quota must be a whole number from 0 to 31 days.')
  }
  const monthStart = `${month}-01`
  const monthEndDate = new Date(`${monthStart}T00:00:00Z`)
  if (!/^\d{4}-\d{2}$/.test(month) || Number.isNaN(monthEndDate.getTime())) {
    throw new Error('Choose a valid month.')
  }
  const monthEnd = new Date(Date.UTC(monthEndDate.getUTCFullYear(), monthEndDate.getUTCMonth() + 1, 0))
    .toISOString()
    .slice(0, 10)

  const peopleRows = await loadAllPages((from, to) =>
    requireClient()
      .from('profiles')
      .select('id,full_name,unique_code')
      .eq('role', role)
      .eq('approval_status', 'approved')
      .order('full_name')
      .range(from, to),
  )
  const people = peopleRows.map((row): LeaveQuotaPerson => {
    if (typeof row.id !== 'string' || typeof row.full_name !== 'string') {
      throw new Error(`An approved ${role} profile is incomplete.`)
    }
    return {
      id: row.id,
      fullName: row.full_name,
      uniqueCode: typeof row.unique_code === 'string' ? row.unique_code : null,
    }
  })
  const peopleIds = people.map((person) => person.id)
  if (!peopleIds.length) return people.map((person) => ({
    ...person,
    usedDays: 0,
    remainingDays: monthlyQuota,
    overQuota: false,
  }))

  const requests = role === 'student'
    ? await loadAllPages((from, to) =>
        requireClient()
          .from('student_leaves')
          .select('student_id,start_date,end_date')
          .eq('status', 'approved')
          .lte('start_date', monthEnd)
          .gte('end_date', monthStart)
          .in('student_id', peopleIds)
          .range(from, to),
      )
    : await loadAllPages((from, to) =>
        requireClient()
          .from('teacher_leaves')
          .select('teacher_id,leave_date')
          .eq('leave_kind', 'leave')
          .eq('status', 'approved')
          .gte('leave_date', monthStart)
          .lte('leave_date', monthEnd)
          .in('teacher_id', peopleIds)
          .range(from, to),
      )

  const usage = new Map<string, number>()
  for (const request of requests) {
    const id = role === 'student' ? request.student_id : request.teacher_id
    if (typeof id !== 'string') throw new Error('An approved leave request has no matching user.')
    const days = role === 'student'
      ? leaveDaysInMonth(String(request.start_date), String(request.end_date), month)
      : 1
    usage.set(id, (usage.get(id) ?? 0) + days)
  }
  return people.map((person) => {
    const usedDays = usage.get(person.id) ?? 0
    return {
      ...person,
      usedDays,
      remainingDays: Math.max(0, monthlyQuota - usedDays),
      overQuota: usedDays > monthlyQuota,
    }
  })
}

function parseTeacherLeave(row: Row): TeacherLeave {
  const leaveKind = row.leave_kind
  const status = row.status
  if ((leaveKind !== 'leave' && leaveKind !== 'holiday')
      || (status !== 'pending' && status !== 'approved' && status !== 'rejected')) {
    throw new Error('A Teacher leave record has an invalid type or status.')
  }
  if (typeof row.id !== 'string'
      || typeof row.leave_date !== 'string'
      || typeof row.reason !== 'string'
      || typeof row.created_at !== 'string') {
    throw new Error('A Teacher leave record is incomplete.')
  }
  return {
    id: row.id,
    teacherId: nullableString(row, 'teacher_id'),
    leaveDate: row.leave_date,
    leaveKind,
    status,
    reason: row.reason,
    reviewedBy: nullableString(row, 'reviewed_by'),
    reviewedAt: nullableString(row, 'reviewed_at'),
    reviewNote: nullableString(row, 'review_note'),
    quotaOverrideBy: nullableString(row, 'quota_override_by'),
    quotaOverrideAt: nullableString(row, 'quota_override_at'),
    quotaOverrideReason: nullableString(row, 'quota_override_reason'),
    createdAt: row.created_at,
  }
}

const teacherLeaveColumns =
  'id,teacher_id,leave_date,leave_kind,status,reason,reviewed_by,reviewed_at,review_note,quota_override_by,quota_override_at,quota_override_reason,created_at'

export interface AdminTeacherLeaveRequest {
  leave: TeacherLeave
  teacherName: string
  uniqueCode: string | null
}

export async function loadAdminTeacherLeaveRequests(
  status: TeacherLeaveStatus | 'all',
): Promise<AdminTeacherLeaveRequest[]> {
  const rows = await loadAllPages((from, to) => {
    let query = requireClient()
      .from('teacher_leaves')
      .select(`${teacherLeaveColumns},teacher:profiles!teacher_leaves_teacher_id_fkey(full_name,unique_code)`)
      .eq('leave_kind', 'leave')
      .order('leave_date', { ascending: false })
      .range(from, to)
    if (status !== 'all') query = query.eq('status', status)
    return query
  })
  return rows.map((row) => {
    const teacher = isRow(row.teacher) ? row.teacher : null
    return {
      leave: parseTeacherLeave(row),
      teacherName: typeof teacher?.full_name === 'string' ? teacher.full_name : 'Teacher',
      uniqueCode: typeof teacher?.unique_code === 'string' ? teacher.unique_code : null,
    }
  })
}

export async function loadTeacherLeaveRequests(teacherId: string): Promise<TeacherLeave[]> {
  const rows = await loadAllPages((from, to) =>
    requireClient()
      .from('teacher_leaves')
      .select(teacherLeaveColumns)
      .eq('teacher_id', teacherId)
      .eq('leave_kind', 'leave')
      .order('leave_date', { ascending: false })
      .range(from, to),
  )
  return rows.map(parseTeacherLeave)
}

export async function submitTeacherLeaveRequest(input: {
  teacherId: string
  leaveDate: string
  reason: string
}): Promise<void> {
  if (!isAttendanceDate(input.leaveDate)) throw new Error('Choose a valid leave date.')
  const reason = input.reason.trim()
  if (reason.length < 2 || reason.length > 1000) {
    throw new Error('Enter a reason of 2 to 1000 characters.')
  }
  const client = requireClient()
  const actor = await client.auth.getUser()
  if (actor.error) throw actor.error
  if (!actor.data.user || actor.data.user.id !== input.teacherId) {
    throw new Error('Sign in again before submitting a Teacher leave request.')
  }

  const result = await client
    .from('teacher_leaves')
    .insert({
      teacher_id: input.teacherId,
      leave_date: input.leaveDate,
      leave_kind: 'leave',
      status: 'pending',
      reason,
      created_by: actor.data.user.id,
    })
    .select('id')
    .single()
  if (result.error) {
    if (result.error.code === '23505') {
      throw new Error('A leave request already exists for this date.')
    }
    throw result.error
  }
  if (typeof result.data?.id !== 'string') {
    throw new Error('The Teacher leave request was not returned after saving.')
  }
}

export async function reviewTeacherLeaveRequest(input: {
  leaveId: string
  decision: Extract<TeacherLeaveStatus, 'approved' | 'rejected'>
  reviewNote: string
  allowQuotaOverride: boolean
  quotaOverrideReason: string
}): Promise<TeacherLeave> {
  const reviewNote = input.reviewNote.trim()
  const quotaOverrideReason = input.quotaOverrideReason.trim()
  if (reviewNote.length > 1000) throw new Error('Review notes must be 1000 characters or fewer.')
  if (quotaOverrideReason.length > 1000) throw new Error('Quota override reasons must be 1000 characters or fewer.')
  const result = await requireClient().rpc('review_teacher_leave', {
    p_leave_id: input.leaveId,
    p_decision: input.decision,
    p_review_note: reviewNote || null,
    p_allow_quota_override: input.allowQuotaOverride,
    p_quota_override_reason: quotaOverrideReason || null,
  })
  if (result.error) throw result.error
  const row = Array.isArray(result.data) ? result.data.find(isRow) : result.data
  if (!isRow(row)) throw new Error('The reviewed Teacher leave request was not returned.')
  return parseTeacherLeave(row)
}
