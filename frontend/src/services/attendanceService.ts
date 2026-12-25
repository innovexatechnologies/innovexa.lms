import { supabase, type PortalRole } from '../lib/supabase'
import type {
  AttendanceCourse,
  AttendanceStudent,
  AttendanceTeacher,
  StudentAttendanceRecord,
  StudentAttendanceStatus,
  TeacherAttendanceRecord,
  TeacherAttendanceStatus,
} from '../types/attendance'
import { isAttendanceDate, isRecentTeacherAttendanceDate } from '../utils/attendanceDates'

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

function isStudentStatus(value: unknown): value is StudentAttendanceStatus {
  return value === 'present' || value === 'absent' || value === 'late' || value === 'excused'
}

function isTeacherStatus(value: unknown): value is TeacherAttendanceStatus {
  return value === 'present' || value === 'absent' || value === 'late' || value === 'leave'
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

function parseCourseRows(value: unknown): AttendanceCourse[] {
  return rowsFrom(value).flatMap((row) => {
    if (typeof row.id !== 'string' || typeof row.title !== 'string') {
      throw new Error('An attendance course record is incomplete.')
    }
    return [{ id: row.id, title: row.title }]
  })
}

function parseStudentAttendanceRow(row: Row): StudentAttendanceRecord {
  const student = relation(row.student)
  const course = relation(row.course)
  if (
    typeof row.id !== 'string'
    || typeof row.course_id !== 'string'
    || typeof row.student_id !== 'string'
    || typeof row.attendance_date !== 'string'
    || !isStudentStatus(row.status)
    || (row.note !== null && typeof row.note !== 'string')
    || (row.marked_by !== null && typeof row.marked_by !== 'string')
    || typeof row.updated_at !== 'string'
  ) {
    throw new Error('An attendance record is incomplete. Refresh the page or contact an administrator.')
  }
  return {
    id: row.id,
    courseId: row.course_id,
    courseTitle: typeof course?.title === 'string' ? course.title : 'Course',
    studentId: row.student_id,
    studentName: typeof student?.full_name === 'string' ? student.full_name : 'Student',
    studentUniqueCode: typeof student?.unique_code === 'string' ? student.unique_code : null,
    attendanceDate: row.attendance_date,
    status: row.status,
    note: typeof row.note === 'string' ? row.note : null,
    markedBy: typeof row.marked_by === 'string' ? row.marked_by : null,
    updatedAt: row.updated_at,
  }
}

function parseTeacherAttendanceRow(row: Row): TeacherAttendanceRecord {
  const teacher = relation(row.teacher)
  if (
    typeof row.id !== 'string'
    || typeof row.teacher_id !== 'string'
    || typeof row.attendance_date !== 'string'
    || !isTeacherStatus(row.status)
    || (row.note !== null && typeof row.note !== 'string')
    || (row.marked_by !== null && typeof row.marked_by !== 'string')
    || typeof row.updated_at !== 'string'
  ) {
    throw new Error('A teacher attendance record is incomplete. Refresh the page or contact an administrator.')
  }
  return {
    id: row.id,
    teacherId: row.teacher_id,
    teacherName: typeof teacher?.full_name === 'string' ? teacher.full_name : 'Teacher',
    teacherUniqueCode: typeof teacher?.unique_code === 'string' ? teacher.unique_code : null,
    attendanceDate: row.attendance_date,
    status: row.status,
    note: typeof row.note === 'string' ? row.note : null,
    markedBy: typeof row.marked_by === 'string' ? row.marked_by : null,
    updatedAt: row.updated_at,
  }
}

export async function loadAttendanceCourses(
  role: PortalRole,
  userId: string,
): Promise<AttendanceCourse[]> {
  const client = requireClient()
  if (role === 'student') {
    const result = await client
      .from('enrollments')
      .select('course_id,course:courses(id,title)')
      .eq('student_id', userId)
      .eq('status', 'approved')
    if (result.error) throw result.error
    const courses = rowsFrom(result.data).flatMap((row) => {
      if (typeof row.course_id !== 'string') {
        throw new Error('An approved enrollment has no course ID.')
      }
      const course = relation(row.course)
      return [{
        id: row.course_id,
        title: typeof course?.title === 'string' ? course.title : 'Course',
      }]
    })
    return [...new Map(courses.map((course) => [course.id, course])).values()]
      .sort((left, right) => left.title.localeCompare(right.title))
  }

  let query = client.from('courses').select('id,title').order('title')
  if (role === 'teacher') query = query.eq('teacher_id', userId)
  const result = await query
  if (result.error) throw result.error
  return parseCourseRows(result.data)
}

export async function loadApprovedAttendanceStudents(courseId: string): Promise<AttendanceStudent[]> {
  const result = await requireClient()
    .from('enrollments')
    .select('student_id,student:profiles!enrollments_student_id_fkey(full_name,email,unique_code)')
    .eq('course_id', courseId)
    .eq('status', 'approved')
    .order('requested_at')
  if (result.error) throw result.error
  return rowsFrom(result.data).map((row) => {
    const student = relation(row.student)
    if (
      typeof row.student_id !== 'string'
      || typeof student?.full_name !== 'string'
      || typeof student.email !== 'string'
    ) {
      throw new Error('An enrolled student profile is incomplete.')
    }
    return {
      id: row.student_id,
      fullName: student.full_name,
      email: student.email,
      uniqueCode: typeof student.unique_code === 'string' ? student.unique_code : null,
    }
  }).sort((left, right) => left.fullName.localeCompare(right.fullName))
}

export async function loadCourseAttendanceForDate(
  courseId: string,
  attendanceDate: string,
): Promise<StudentAttendanceRecord[]> {
  if (!isAttendanceDate(attendanceDate)) throw new Error('Choose a valid attendance date.')
  const result = await requireClient()
    .from('student_attendance')
    .select('id,course_id,student_id,attendance_date,status,note,marked_by,updated_at,student:profiles!student_attendance_student_id_fkey(full_name,email,unique_code)')
    .eq('course_id', courseId)
    .eq('attendance_date', attendanceDate)
    .order('student_id')
  if (result.error) throw result.error
  return rowsFrom(result.data).map(parseStudentAttendanceRow)
}

export async function loadStudentAttendanceHistory(
  studentId: string,
  filters: { courseId?: string; startDate?: string; endDate?: string } = {},
): Promise<StudentAttendanceRecord[]> {
  if (filters.startDate && !isAttendanceDate(filters.startDate)) {
    throw new Error('Choose a valid attendance start date.')
  }
  if (filters.endDate && !isAttendanceDate(filters.endDate)) {
    throw new Error('Choose a valid attendance end date.')
  }
  if (filters.startDate && filters.endDate && filters.startDate > filters.endDate) {
    throw new Error('The end date must be on or after the start date.')
  }
  const client = requireClient()
  const result = await loadAllPages((from, to) => {
    let query = client
      .from('student_attendance')
      .select('id,course_id,student_id,attendance_date,status,note,marked_by,updated_at,course:courses(title)')
      .eq('student_id', studentId)
      .order('attendance_date', { ascending: false })
      .range(from, to)
    if (filters.courseId) query = query.eq('course_id', filters.courseId)
    if (filters.startDate) query = query.gte('attendance_date', filters.startDate)
    if (filters.endDate) query = query.lte('attendance_date', filters.endDate)
    return query
  })
  return result.map(parseStudentAttendanceRow)
}

export async function loadAdminStudentAttendanceRecords(): Promise<StudentAttendanceRecord[]> {
  const client = requireClient()
  const result = await loadAllPages((from, to) =>
    client
      .from('student_attendance')
      .select('id,course_id,student_id,attendance_date,status,note,marked_by,updated_at,course:courses(title),student:profiles!student_attendance_student_id_fkey(full_name,email,unique_code)')
      .order('attendance_date', { ascending: false })
      .range(from, to),
  )
  return result.map(parseStudentAttendanceRow)
}

export async function saveStudentAttendance(input: {
  courseId: string
  attendanceDate: string
  markedBy: string
  actorRole: 'admin' | 'teacher'
  records: Array<{
    studentId: string
    status: StudentAttendanceStatus
    note: string
  }>
}): Promise<void> {
  if (!isAttendanceDate(input.attendanceDate)) throw new Error('Choose a valid attendance date.')
  if (input.actorRole === 'teacher' && !isRecentTeacherAttendanceDate(input.attendanceDate)) {
    throw new Error('Teachers can edit attendance for today and yesterday only.')
  }
  if (!input.records.length) throw new Error('There are no attendance marks to save.')
  const values = input.records.map((record) => {
    const note = record.note.trim()
    if (note.length > 500) throw new Error('Attendance notes must be 500 characters or fewer.')
    return {
      course_id: input.courseId,
      student_id: record.studentId,
      attendance_date: input.attendanceDate,
      status: record.status,
      note: note || null,
      marked_by: input.markedBy,
    }
  })
  const result = await requireClient()
    .from('student_attendance')
    .upsert(values, { onConflict: 'course_id,student_id,attendance_date' })
    .select('id,student_id')
  if (result.error) throw result.error
  const savedIds = new Set(rowsFrom(result.data).flatMap((row) =>
    typeof row.student_id === 'string' ? [row.student_id] : [],
  ))
  if (savedIds.size !== values.length || values.some((value) => !savedIds.has(value.student_id))) {
    throw new Error('Not all attendance marks were saved. Refresh and try again.')
  }
}

export async function loadApprovedAttendanceTeachers(): Promise<AttendanceTeacher[]> {
  const result = await requireClient()
    .from('profiles')
    .select('id,full_name,email,unique_code')
    .eq('role', 'teacher')
    .eq('approval_status', 'approved')
    .order('full_name')
  if (result.error) throw result.error
  return rowsFrom(result.data).map((row) => {
    if (typeof row.id !== 'string' || typeof row.full_name !== 'string' || typeof row.email !== 'string') {
      throw new Error('An approved teacher profile is incomplete.')
    }
    return {
      id: row.id,
      fullName: row.full_name,
      email: row.email,
      uniqueCode: typeof row.unique_code === 'string' ? row.unique_code : null,
    }
  })
}

export async function loadTeacherAttendanceForMonth(
  teacherId: string,
  startDate: string,
  endDate: string,
): Promise<TeacherAttendanceRecord[]> {
  if (!isAttendanceDate(startDate) || !isAttendanceDate(endDate) || startDate > endDate) {
    throw new Error('Choose a valid attendance month.')
  }
  const client = requireClient()
  const result = await loadAllPages((from, to) =>
    client
      .from('teacher_attendance')
      .select('id,teacher_id,attendance_date,status,note,marked_by,updated_at,teacher:profiles!teacher_attendance_teacher_id_fkey(full_name,unique_code)')
      .eq('teacher_id', teacherId)
      .gte('attendance_date', startDate)
      .lte('attendance_date', endDate)
      .order('attendance_date', { ascending: false })
      .range(from, to),
  )
  return result.map(parseTeacherAttendanceRow)
}

export async function loadAdminTeacherAttendanceForMonth(
  startDate: string,
  endDate: string,
): Promise<TeacherAttendanceRecord[]> {
  if (!isAttendanceDate(startDate) || !isAttendanceDate(endDate) || startDate > endDate) {
    throw new Error('Choose a valid attendance month.')
  }
  const client = requireClient()
  const result = await loadAllPages((from, to) =>
    client
      .from('teacher_attendance')
      .select('id,teacher_id,attendance_date,status,note,marked_by,updated_at,teacher:profiles!teacher_attendance_teacher_id_fkey(full_name,unique_code)')
      .gte('attendance_date', startDate)
      .lte('attendance_date', endDate)
      .order('attendance_date', { ascending: false })
      .range(from, to),
  )
  return result.map(parseTeacherAttendanceRow)
}

export async function saveTeacherAttendance(input: {
  attendanceDate: string
  markedBy: string
  records: Array<{
    teacherId: string
    status: TeacherAttendanceStatus
    note: string
  }>
}): Promise<void> {
  if (!isAttendanceDate(input.attendanceDate)) throw new Error('Choose a valid attendance date.')
  if (!input.records.length) throw new Error('There are no teacher attendance marks to save.')
  const values = input.records.map((record) => {
    const note = record.note.trim()
    if (note.length > 500) throw new Error('Attendance notes must be 500 characters or fewer.')
    return {
      teacher_id: record.teacherId,
      attendance_date: input.attendanceDate,
      status: record.status,
      note: note || null,
      marked_by: input.markedBy,
    }
  })
  const result = await requireClient()
    .from('teacher_attendance')
    .upsert(values, { onConflict: 'teacher_id,attendance_date' })
    .select('id,teacher_id')
  if (result.error) throw result.error
  const savedIds = new Set(rowsFrom(result.data).flatMap((row) =>
    typeof row.teacher_id === 'string' ? [row.teacher_id] : [],
  ))
  if (savedIds.size !== values.length || values.some((value) => !savedIds.has(value.teacher_id))) {
    throw new Error('Not all teacher attendance marks were saved. Refresh and try again.')
  }
}
