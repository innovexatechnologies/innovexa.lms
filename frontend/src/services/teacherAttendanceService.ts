import { supabase } from '../lib/supabase'
import { isAttendanceDate } from '../utils/attendanceDates'
import type {
  AutomatedTeacherAttendanceStatus,
  TeacherAttendanceAudit,
  TeacherAttendanceDailySummary,
  TeacherAttendanceMarkSource,
  TeacherAttendanceRecord,
  TeacherAttendanceSummary,
  TeacherAttendanceToday,
  TeacherLeave,
  TeacherLeaveKind,
  TeacherLeaveStatus,
  TeacherSchedule,
} from '../types/teacherAttendance'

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

function requiredNumber(row: Row, key: string, recordName: string): number {
  const value = row[key]
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${recordName} is incomplete (${key}).`)
  }
  return value
}

function nullableNumber(row: Row, key: string, recordName: string): number | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${recordName} is incomplete (${key}).`)
  }
  return value
}

function isAttendanceStatus(value: unknown): value is AutomatedTeacherAttendanceStatus {
  return value === 'present' || value === 'late' || value === 'absent' || value === 'approved_leave'
}

function isMarkSource(value: unknown): value is TeacherAttendanceMarkSource {
  return value === 'teacher' || value === 'admin' || value === 'system'
}

function parseToday(value: unknown): TeacherAttendanceToday {
  const row = Array.isArray(value) ? value.find(isRow) : value
  if (!isRow(row)) throw new Error('Today’s attendance state was not returned by the database.')
  const status = row.status
  if (status !== null && status !== undefined && !isAttendanceStatus(status)) {
    throw new Error('Today’s attendance status is invalid.')
  }
  if (typeof row.is_scheduled !== 'boolean'
      || typeof row.approved_leave !== 'boolean'
      || typeof row.holiday !== 'boolean') {
    throw new Error('Today’s schedule state is incomplete.')
  }
  return {
    attendanceDate: requiredString(row, 'attendance_date', 'Today’s attendance'),
    isScheduled: row.is_scheduled,
    shiftStart: nullableString(row, 'shift_start', 'Today’s schedule'),
    shiftEnd: nullableString(row, 'shift_end', 'Today’s schedule'),
    graceMinutes: nullableNumber(row, 'grace_minutes', 'Today’s schedule'),
    approvedLeave: row.approved_leave,
    holiday: row.holiday,
    attendanceId: nullableString(row, 'attendance_id', 'Today’s attendance'),
    status: status === null || status === undefined ? null : status,
    checkInAt: nullableString(row, 'check_in_at', 'Today’s attendance'),
    checkOutAt: nullableString(row, 'check_out_at', 'Today’s attendance'),
    workedMinutes: nullableNumber(row, 'worked_minutes', 'Today’s attendance'),
  }
}

function parseDailySummary(value: unknown): TeacherAttendanceDailySummary {
  const row = Array.isArray(value) ? value.find(isRow) : value
  if (!isRow(row)) throw new Error('The daily attendance summary was not returned by the database.')
  return {
    attendanceDate: requiredString(row, 'attendance_date', 'Daily attendance summary'),
    presentCount: requiredNumber(row, 'present_count', 'Daily attendance summary'),
    lateCount: requiredNumber(row, 'late_count', 'Daily attendance summary'),
    absentCount: requiredNumber(row, 'absent_count', 'Daily attendance summary'),
  }
}

function parseAttendanceRecord(row: Row): TeacherAttendanceRecord {
  if (!isAttendanceStatus(row.status) || !isMarkSource(row.mark_source)) {
    throw new Error('A Teacher attendance record has an invalid status or source.')
  }
  const previousStatus = row.previous_status
  if (previousStatus !== null && previousStatus !== undefined && !isAttendanceStatus(previousStatus)) {
    throw new Error('A Teacher attendance audit status is invalid.')
  }
  return {
    id: requiredString(row, 'id', 'Teacher attendance'),
    teacherId: requiredString(row, 'teacher_id', 'Teacher attendance'),
    attendanceDate: requiredString(row, 'attendance_date', 'Teacher attendance'),
    status: row.status,
    note: nullableString(row, 'note', 'Teacher attendance'),
    checkInAt: nullableString(row, 'check_in_at', 'Teacher attendance'),
    checkOutAt: nullableString(row, 'check_out_at', 'Teacher attendance'),
    workedMinutes: nullableNumber(row, 'worked_minutes', 'Teacher attendance'),
    markSource: row.mark_source,
    markedBy: nullableString(row, 'marked_by', 'Teacher attendance'),
    overriddenBy: nullableString(row, 'overridden_by', 'Teacher attendance'),
    overriddenAt: nullableString(row, 'overridden_at', 'Teacher attendance'),
    overrideReason: nullableString(row, 'override_reason', 'Teacher attendance'),
    previousStatus: previousStatus === null || previousStatus === undefined ? null : previousStatus,
    updatedAt: requiredString(row, 'updated_at', 'Teacher attendance'),
  }
}

function parseSummary(row: Row): TeacherAttendanceSummary {
  const percentage = row.attendance_percentage
  if (percentage !== null && percentage !== undefined
      && (typeof percentage !== 'number' || !Number.isFinite(percentage))) {
    throw new Error('A Teacher attendance summary has an invalid percentage.')
  }
  return {
    teacherId: requiredString(row, 'teacher_id', 'Teacher attendance summary'),
    teacherName: requiredString(row, 'teacher_name', 'Teacher attendance summary'),
    teacherUniqueCode: nullableString(row, 'teacher_unique_code', 'Teacher attendance summary'),
    attendanceMonth: requiredString(row, 'attendance_month', 'Teacher attendance summary'),
    scheduledDays: requiredNumber(row, 'scheduled_days', 'Teacher attendance summary'),
    approvedLeaveDays: requiredNumber(row, 'approved_leave_days', 'Teacher attendance summary'),
    presentCount: requiredNumber(row, 'present_count', 'Teacher attendance summary'),
    lateCount: requiredNumber(row, 'late_count', 'Teacher attendance summary'),
    absentCount: requiredNumber(row, 'absent_count', 'Teacher attendance summary'),
    workedMinutes: requiredNumber(row, 'worked_minutes', 'Teacher attendance summary'),
    attendancePercentage: percentage === null || percentage === undefined ? null : percentage,
  }
}

function parseSchedule(row: Row): TeacherSchedule {
  if (!Array.isArray(row.active_days)
      || row.active_days.some((day) => typeof day !== 'number' || !Number.isInteger(day))) {
    throw new Error('A Teacher schedule has invalid active weekdays.')
  }
  return {
    id: requiredString(row, 'id', 'Teacher schedule'),
    teacherId: requiredString(row, 'teacher_id', 'Teacher schedule'),
    startTime: requiredString(row, 'start_time', 'Teacher schedule'),
    endTime: requiredString(row, 'end_time', 'Teacher schedule'),
    graceMinutes: requiredNumber(row, 'grace_minutes', 'Teacher schedule'),
    activeDays: row.active_days,
    effectiveFrom: requiredString(row, 'effective_from', 'Teacher schedule'),
    effectiveTo: nullableString(row, 'effective_to', 'Teacher schedule'),
  }
}

function parseLeave(row: Row): TeacherLeave {
  if ((row.leave_kind !== 'leave' && row.leave_kind !== 'holiday')
      || (row.status !== 'pending' && row.status !== 'approved' && row.status !== 'rejected')) {
    throw new Error('A Teacher leave record has an invalid type or status.')
  }
  return {
    id: requiredString(row, 'id', 'Teacher leave'),
    teacherId: nullableString(row, 'teacher_id', 'Teacher leave'),
    leaveDate: requiredString(row, 'leave_date', 'Teacher leave'),
    leaveKind: row.leave_kind,
    status: row.status,
    reason: requiredString(row, 'reason', 'Teacher leave'),
    reviewedBy: nullableString(row, 'reviewed_by', 'Teacher leave'),
    reviewedAt: nullableString(row, 'reviewed_at', 'Teacher leave'),
    createdAt: requiredString(row, 'created_at', 'Teacher leave'),
  }
}

function parseAudit(row: Row): TeacherAttendanceAudit {
  const admin = relation(row.admin)
  const previousStatus = row.previous_status
  if ((previousStatus !== null && previousStatus !== undefined && !isAttendanceStatus(previousStatus))
      || !isAttendanceStatus(row.new_status)) {
    throw new Error('A Teacher attendance audit entry has an invalid status.')
  }
  return {
    id: requiredString(row, 'id', 'Teacher attendance audit'),
    attendanceId: requiredString(row, 'attendance_id', 'Teacher attendance audit'),
    teacherId: requiredString(row, 'teacher_id', 'Teacher attendance audit'),
    attendanceDate: requiredString(row, 'attendance_date', 'Teacher attendance audit'),
    previousStatus: previousStatus === null || previousStatus === undefined ? null : previousStatus,
    newStatus: row.new_status,
    previousCheckInAt: nullableString(row, 'previous_check_in_at', 'Teacher attendance audit'),
    previousCheckOutAt: nullableString(row, 'previous_check_out_at', 'Teacher attendance audit'),
    checkInAt: nullableString(row, 'check_in_at', 'Teacher attendance audit'),
    checkOutAt: nullableString(row, 'check_out_at', 'Teacher attendance audit'),
    overriddenBy: requiredString(row, 'overridden_by', 'Teacher attendance audit'),
    overriddenByName: typeof admin?.full_name === 'string' ? admin.full_name : null,
    overriddenAt: requiredString(row, 'overridden_at', 'Teacher attendance audit'),
    overrideReason: requiredString(row, 'override_reason', 'Teacher attendance audit'),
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

function validateDateRange(startDate?: string, endDate?: string) {
  if (startDate && !isAttendanceDate(startDate)) throw new Error('Choose a valid start date.')
  if (endDate && !isAttendanceDate(endDate)) throw new Error('Choose a valid end date.')
  if (startDate && endDate && startDate > endDate) {
    throw new Error('The end date must be on or after the start date.')
  }
}

export async function loadTeacherAttendanceToday(): Promise<TeacherAttendanceToday> {
  const result = await requireClient().rpc('teacher_attendance_today')
  if (result.error) throw result.error
  return parseToday(result.data)
}

export async function loadAdminTeacherAttendanceToday(): Promise<TeacherAttendanceDailySummary> {
  const result = await requireClient().rpc('admin_teacher_attendance_today')
  if (result.error) throw result.error
  return parseDailySummary(result.data)
}

async function callAttendanceRpc(name: 'teacher_check_in' | 'teacher_check_out') {
  const result = await requireClient().rpc(name)
  if (result.error) throw result.error
  const row = Array.isArray(result.data) ? result.data.find(isRow) : result.data
  if (!isRow(row)) throw new Error('The attendance action did not return a saved record.')
  return parseAttendanceRecord(row)
}

export function checkInTeacher(): Promise<TeacherAttendanceRecord> {
  return callAttendanceRpc('teacher_check_in')
}

export function checkOutTeacher(): Promise<TeacherAttendanceRecord> {
  return callAttendanceRpc('teacher_check_out')
}

export async function loadTeacherAttendanceHistory(
  teacherId: string,
): Promise<TeacherAttendanceRecord[]> {
  const result = await loadAllPages((from, to) =>
    requireClient()
      .from('teacher_attendance')
      .select('id,teacher_id,attendance_date,status,note,check_in_at,check_out_at,worked_minutes,mark_source,marked_by,overridden_by,overridden_at,override_reason,previous_status,updated_at')
      .eq('teacher_id', teacherId)
      .order('attendance_date', { ascending: false })
      .range(from, to),
  )
  return result.map(parseAttendanceRecord)
}

export async function loadTeacherAttendanceSummaries(
  teacherId?: string,
  attendanceMonth?: string,
): Promise<TeacherAttendanceSummary[]> {
  if (attendanceMonth && !/^\d{4}-\d{2}-01$/.test(attendanceMonth)) {
    throw new Error('Choose a valid attendance month.')
  }
  const client = requireClient()
  const result = await loadAllPages((from, to) => {
    let query = client
      .from('teacher_attendance_summary')
      .select('teacher_id,teacher_name,teacher_unique_code,attendance_month,scheduled_days,approved_leave_days,present_count,late_count,absent_count,worked_minutes,attendance_percentage')
      .order('attendance_month', { ascending: false })
      .range(from, to)
    if (teacherId) query = query.eq('teacher_id', teacherId)
    if (attendanceMonth) query = query.eq('attendance_month', attendanceMonth)
    return query
  })
  return result.map(parseSummary)
}

export async function loadAdminTeacherSchedules(): Promise<TeacherSchedule[]> {
  const result = await loadAllPages((from, to) =>
    requireClient()
      .from('teacher_schedules')
      .select('id,teacher_id,start_time,end_time,grace_minutes,active_days,effective_from,effective_to')
      .order('effective_from', { ascending: false })
      .range(from, to),
  )
  return result.map(parseSchedule)
}

export async function saveTeacherSchedule(input: {
  teacherId: string
  startTime: string
  endTime: string
  graceMinutes: number
  activeDays: number[]
  effectiveFrom: string
  effectiveTo: string | null
}): Promise<TeacherSchedule> {
  if (!input.teacherId) throw new Error('Choose an approved Teacher.')
  if (!/^\d{2}:\d{2}$/.test(input.startTime) || !/^\d{2}:\d{2}$/.test(input.endTime)
      || input.startTime >= input.endTime) {
    throw new Error('Shift end time must be later than shift start time.')
  }
  if (!Number.isInteger(input.graceMinutes) || input.graceMinutes < 0 || input.graceMinutes > 720) {
    throw new Error('Grace minutes must be between 0 and 720.')
  }
  if (!input.activeDays.length || input.activeDays.some((day) => !Number.isInteger(day) || day < 1 || day > 7)) {
    throw new Error('Select one or more valid active weekdays.')
  }
  validateDateRange(input.effectiveFrom, input.effectiveTo ?? undefined)
  const result = await requireClient().rpc('admin_save_teacher_schedule', {
    p_teacher_id: input.teacherId,
    p_start_time: input.startTime,
    p_end_time: input.endTime,
    p_grace_minutes: input.graceMinutes,
    p_active_days: input.activeDays,
    p_effective_from: input.effectiveFrom,
    p_effective_to: input.effectiveTo,
  })
  if (result.error) throw result.error
  const row = Array.isArray(result.data) ? result.data.find(isRow) : result.data
  if (!isRow(row)) throw new Error('The schedule was not returned after saving.')
  return parseSchedule(row)
}

export async function loadAdminTeacherAttendanceRecords(filters: {
  teacherId?: string
  startDate?: string
  endDate?: string
  status?: AutomatedTeacherAttendanceStatus | ''
}): Promise<TeacherAttendanceRecord[]> {
  validateDateRange(filters.startDate, filters.endDate)
  const client = requireClient()
  const result = await loadAllPages((from, to) => {
    let query = client
      .from('teacher_attendance')
      .select('id,teacher_id,attendance_date,status,note,check_in_at,check_out_at,worked_minutes,mark_source,marked_by,overridden_by,overridden_at,override_reason,previous_status,updated_at')
      .order('attendance_date', { ascending: false })
      .range(from, to)
    if (filters.teacherId) query = query.eq('teacher_id', filters.teacherId)
    if (filters.startDate) query = query.gte('attendance_date', filters.startDate)
    if (filters.endDate) query = query.lte('attendance_date', filters.endDate)
    if (filters.status) query = query.eq('status', filters.status)
    return query
  })
  return result.map(parseAttendanceRecord)
}

export async function loadTeacherAttendanceAudit(filters: {
  teacherId?: string
  startDate?: string
  endDate?: string
}): Promise<TeacherAttendanceAudit[]> {
  validateDateRange(filters.startDate, filters.endDate)
  const client = requireClient()
  const result = await loadAllPages((from, to) => {
    let query = client
      .from('teacher_attendance_audit')
      .select('id,attendance_id,teacher_id,attendance_date,previous_status,new_status,previous_check_in_at,previous_check_out_at,check_in_at,check_out_at,overridden_by,overridden_at,override_reason,admin:profiles!teacher_attendance_audit_overridden_by_fkey(full_name)')
      .order('overridden_at', { ascending: false })
      .range(from, to)
    if (filters.teacherId) query = query.eq('teacher_id', filters.teacherId)
    if (filters.startDate) query = query.gte('attendance_date', filters.startDate)
    if (filters.endDate) query = query.lte('attendance_date', filters.endDate)
    return query
  })
  return result.map(parseAudit)
}

export async function overrideTeacherAttendance(input: {
  teacherId: string
  attendanceDate: string
  status: AutomatedTeacherAttendanceStatus
  checkInAt: string | null
  checkOutAt: string | null
  reason: string
}): Promise<TeacherAttendanceRecord> {
  if (!input.teacherId) throw new Error('Choose a Teacher.')
  if (!isAttendanceDate(input.attendanceDate)) throw new Error('Choose a valid attendance date.')
  const reason = input.reason.trim()
  if (reason.length < 2 || reason.length > 1000) {
    throw new Error('An override reason of 2 to 1000 characters is required.')
  }
  if (input.checkOutAt && (!input.checkInAt || input.checkOutAt < input.checkInAt)) {
    throw new Error('Check-out must be on or after check-in.')
  }
  const result = await requireClient().rpc('admin_override_attendance', {
    p_teacher_id: input.teacherId,
    p_attendance_date: input.attendanceDate,
    p_status: input.status,
    p_check_in_at: input.checkInAt,
    p_check_out_at: input.checkOutAt,
    p_override_reason: reason,
  })
  if (result.error) throw result.error
  const row = Array.isArray(result.data) ? result.data.find(isRow) : result.data
  if (!isRow(row)) throw new Error('The Admin override was not returned after saving.')
  return parseAttendanceRecord(row)
}

export async function loadAdminTeacherLeaves(): Promise<TeacherLeave[]> {
  const result = await loadAllPages((from, to) =>
    requireClient()
      .from('teacher_leaves')
      .select('id,teacher_id,leave_date,leave_kind,status,reason,reviewed_by,reviewed_at,created_at')
      .order('leave_date', { ascending: false })
      .range(from, to),
  )
  return result.map(parseLeave)
}

export async function saveTeacherLeave(input: {
  teacherId: string | null
  leaveDate: string
  leaveKind: TeacherLeaveKind
  status: TeacherLeaveStatus
  reason: string
}): Promise<void> {
  if (!isAttendanceDate(input.leaveDate)) throw new Error('Choose a valid leave or holiday date.')
  if ((input.leaveKind === 'leave' && !input.teacherId)
      || (input.leaveKind === 'holiday' && input.teacherId)) {
    throw new Error('Choose a Teacher for leave, or no Teacher for an institute holiday.')
  }
  const reason = input.reason.trim()
  if (reason.length < 2 || reason.length > 1000) {
    throw new Error('Enter a reason of 2 to 1000 characters.')
  }
  const client = requireClient()
  let existingQuery = client
    .from('teacher_leaves')
    .select('id')
    .eq('leave_date', input.leaveDate)
    .eq('leave_kind', input.leaveKind)
  existingQuery = input.teacherId
    ? existingQuery.eq('teacher_id', input.teacherId)
    : existingQuery.is('teacher_id', null)
  const existingResult = await existingQuery.maybeSingle()
  if (existingResult.error) throw existingResult.error
  const actorResult = await client.auth.getUser()
  if (actorResult.error) throw actorResult.error
  if (!actorResult.data.user) throw new Error('Sign in again before managing Teacher leave.')
  const reviewedAt = input.status === 'pending' ? null : new Date().toISOString()
  const values = {
    teacher_id: input.teacherId,
    leave_date: input.leaveDate,
    leave_kind: input.leaveKind,
    status: input.status,
    reason,
    reviewed_by: input.status === 'pending' ? null : actorResult.data.user.id,
    reviewed_at: reviewedAt,
  }
  const result = existingResult.data
    ? await client.from('teacher_leaves').update(values).eq('id', existingResult.data.id)
    : await client.from('teacher_leaves').insert({
      ...values,
      created_by: actorResult.data.user.id,
    })
  if (result.error) throw result.error
}

export async function updateTeacherLeaveStatus(
  leaveId: string,
  status: TeacherLeaveStatus,
): Promise<void> {
  const client = requireClient()
  const actorResult = await client.auth.getUser()
  if (actorResult.error) throw actorResult.error
  if (!actorResult.data.user) throw new Error('Sign in again before reviewing Teacher leave.')
  const result = await client
    .from('teacher_leaves')
    .update({
      status,
      reviewed_by: actorResult.data.user.id,
      reviewed_at: new Date().toISOString(),
    })
    .eq('id', leaveId)
  if (result.error) throw result.error
}

export async function removeTeacherLeave(leaveId: string): Promise<void> {
  const result = await requireClient().from('teacher_leaves').delete().eq('id', leaveId)
  if (result.error) throw result.error
}
