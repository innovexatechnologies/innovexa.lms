import type { PortalRole } from '../lib/supabase'
import { supabase } from '../lib/supabase'
import type {
  CourseCatalogItem,
  CourseCategoryOption,
  CourseStatus,
} from '../types/course'
import {
  calculateCourseDurationMonths,
  isValidCourseDate,
} from '../utils/courseDates'
import { countCourseCharacters } from '../utils/courseText'
import { courseThumbnailType, validateCourseThumbnailFile } from '../utils/courseThumbnail'
import { createAnnouncement } from './announcementService'

type Row = Record<string, unknown>

export interface CourseChoice {
  id: string
  title: string
  category_id: string
  status: CourseStatus
  teacher_id: string | null
}

export interface CourseTeacherChoice {
  id: string
  full_name: string
  email: string
  unique_code: string | null
}

export interface CourseManagementOptions {
  categories: CourseCategoryOption[]
  courses: CourseChoice[]
  teachers: CourseTeacherChoice[]
}

export interface CourseSaveInput {
  courseId?: string
  createdBy: string
  title: string
  shortDescription: string
  description: string
  categoryId: string
  durationHours: number | null
  creditHours: number
  startDate: string | null
  endDate: string | null
  durationMonths: number | null
  thumbnailFile: File | null
  previousThumbnailPath: string | null
  status: CourseStatus
}

export interface CourseSaveResult {
  id: string
  thumbnailCleanupWarning: string | null
}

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

function isCourseStatus(value: unknown): value is CourseStatus {
  return value === 'draft' || value === 'published' || value === 'archived'
}

export function parseCourseCatalogItem(value: unknown): CourseCatalogItem | null {
  if (!isRow(value)) return null
  const category = relation(value.category)
  const teacher = relation(value.teacher)
  const thumbnailPath = typeof value.thumbnail_path === 'string'
    ? value.thumbnail_path
    : null
  if (
    typeof value.id !== 'string'
    || typeof value.title !== 'string'
    || typeof value.category_id !== 'string'
    || !isCourseStatus(value.status)
    || (value.short_description !== null && typeof value.short_description !== 'string')
    || (value.thumbnail_path !== null && typeof value.thumbnail_path !== 'string')
    || (value.teacher_id !== null && typeof value.teacher_id !== 'string')
    || (value.start_date !== null && typeof value.start_date !== 'string')
    || (value.end_date !== null && typeof value.end_date !== 'string')
    || (value.duration_months !== null
      && (typeof value.duration_months !== 'number' || !Number.isInteger(value.duration_months)))
    || (value.duration_hours !== null
      && (typeof value.duration_hours !== 'number' || !Number.isFinite(value.duration_hours)))
    || (value.credit_hours !== null
      && (typeof value.credit_hours !== 'number' || !Number.isFinite(value.credit_hours)))
  ) return null

  return {
    id: value.id,
    title: value.title,
    shortDescription: typeof value.short_description === 'string'
      ? value.short_description
      : null,
    description: typeof value.description === 'string' ? value.description : '',
    thumbnailPath,
    thumbnailUrl: thumbnailPath
      ? requireClient().storage.from('course-thumbnails').getPublicUrl(thumbnailPath).data.publicUrl
      : null,
    categoryId: value.category_id,
    categoryName: typeof category?.name === 'string' ? category.name : 'Course',
    teacherName: typeof teacher?.full_name === 'string' ? teacher.full_name : null,
    teacherUniqueCode: typeof teacher?.unique_code === 'string' ? teacher.unique_code : null,
    status: value.status,
    teacherId: typeof value.teacher_id === 'string' ? value.teacher_id : null,
    startDate: typeof value.start_date === 'string' ? value.start_date : null,
    endDate: typeof value.end_date === 'string' ? value.end_date : null,
    durationMonths: typeof value.duration_months === 'number' ? value.duration_months : null,
    durationHours: typeof value.duration_hours === 'number' ? value.duration_hours : null,
    creditHours: typeof value.credit_hours === 'number' ? value.credit_hours : null,
  }
}

export function parseCourseCatalogItems(value: unknown): CourseCatalogItem[] {
  return rowsFrom(value).map((row) => {
    const course = parseCourseCatalogItem(row)
    if (!course) {
      throw new Error('A course record is incomplete. Refresh the catalog or contact an administrator.')
    }
    return course
  })
}

export async function loadCourseManagementOptions(
  role: PortalRole,
): Promise<CourseManagementOptions> {
  const client = requireClient()
  const [categoryResult, courseResult] = await Promise.all([
    client.from('course_categories').select('id,name').order('name'),
    client.from('courses').select('id,title,category_id,status,teacher_id').order('title'),
  ])
  if (categoryResult.error) throw categoryResult.error
  if (courseResult.error) throw courseResult.error

  let teacherRows: Row[] = []
  if (role === 'admin') {
    const teacherResult = await client
      .from('profiles')
      .select('id,full_name,email,unique_code')
      .eq('role', 'teacher')
      .eq('approval_status', 'approved')
      .order('full_name')
    if (teacherResult.error) throw teacherResult.error
    teacherRows = rowsFrom(teacherResult.data)
  }

  return {
    categories: rowsFrom(categoryResult.data).flatMap((row) =>
      typeof row.id === 'string' && typeof row.name === 'string'
        ? [{ id: row.id, name: row.name }]
        : [],
    ),
    courses: rowsFrom(courseResult.data).flatMap((row) =>
      typeof row.id === 'string'
        && typeof row.title === 'string'
        && typeof row.category_id === 'string'
        && isCourseStatus(row.status)
        && (typeof row.teacher_id === 'string' || row.teacher_id === null)
        ? [{
            id: row.id,
            title: row.title,
            category_id: row.category_id,
            status: row.status,
            teacher_id: row.teacher_id,
          }]
        : [],
    ),
    teachers: teacherRows.flatMap((row) =>
      typeof row.id === 'string'
        && typeof row.full_name === 'string'
        && typeof row.email === 'string'
        && (typeof row.unique_code === 'string' || row.unique_code === null)
        ? [{
            id: row.id,
            full_name: row.full_name,
            email: row.email,
            unique_code: row.unique_code,
          }]
        : [],
    ),
  }
}

const courseCardColumns = `
  id,title,slug,short_description,description,thumbnail_path,status,duration_hours,credit_hours,
  duration_months,start_date,end_date,category_id,teacher_id,
  category:course_categories(name)
`

export async function loadPortalCourseRows(input: {
  role: PortalRole
  profileId: string
  section: 'courses' | 'my-courses' | 'course-catalog'
}): Promise<{ rows: Row[]; enrollmentStatus: Record<string, string> }> {
  const client = requireClient()
  if (input.role === 'teacher') {
    const result = await client
      .from('courses')
      .select(courseCardColumns)
      .eq('teacher_id', input.profileId)
      .order('title')
    if (result.error) throw result.error
    return { rows: rowsFrom(result.data), enrollmentStatus: {} }
  }

  if (input.role === 'student') {
    const enrollmentResult = await client
      .from('enrollments')
      .select('course_id,status')
      .eq('student_id', input.profileId)
    if (enrollmentResult.error) throw enrollmentResult.error
    const enrollmentRows = rowsFrom(enrollmentResult.data)
    const enrollmentStatus = Object.fromEntries(
      enrollmentRows.flatMap((enrollment) =>
        typeof enrollment.course_id === 'string' && typeof enrollment.status === 'string'
          ? [[enrollment.course_id, enrollment.status]]
          : [],
      ),
    )
    let query = client.from('courses').select(courseCardColumns).order('title')
    if (input.section === 'my-courses') {
      const approvedCourseIds = [...new Set(enrollmentRows.flatMap((enrollment) =>
        enrollment.status === 'approved' && typeof enrollment.course_id === 'string'
          ? [enrollment.course_id]
          : [],
      ))]
      if (!approvedCourseIds.length) return { rows: [], enrollmentStatus }
      query = query.in('id', approvedCourseIds)
    } else {
      query = query.eq('status', 'published')
    }
    const result = await query
    if (result.error) throw result.error
    return { rows: rowsFrom(result.data), enrollmentStatus }
  }

  const result = await client
    .from('courses')
    .select(`
      ${courseCardColumns},
      teacher:profiles!courses_teacher_id_fkey(full_name,unique_code)
    `)
    .order('created_at', { ascending: false })
  if (result.error) throw result.error
  return { rows: rowsFrom(result.data), enrollmentStatus: {} }
}

export function courseErrorMessage(error: unknown): string {
  if (!isRow(error)) return error instanceof Error ? error.message : 'The course could not be saved.'
  const code = typeof error.code === 'string' ? error.code : ''
  const message = typeof error.message === 'string' ? error.message : ''
  if (code === '23505') return 'A course with this title already exists.'
  if (code === '22023' && message) return message
  if (message.includes('courses_title_length_check')) {
    return 'Course title must be between 5 and 60 characters.'
  }
  if (message.includes('courses_short_description_length_check')) {
    return 'Short description must be between 40 and 160 characters.'
  }
  if (message.includes('courses_description_length_check')) {
    return 'Course details must be 1000 characters or fewer.'
  }
  if (message.includes('courses_date_range_check')) {
    return 'Course end date must be on or after the start date.'
  }
  if (
    message.includes('courses_credit_hours_required_for_publish')
    || message.includes('Set valid credit hours before publishing')
  ) {
    return 'Set valid course credit hours before publishing.'
  }
  return message || 'The course could not be saved.'
}

export async function saveManagedCourse(input: CourseSaveInput): Promise<CourseSaveResult> {
  const client = requireClient()
  const title = input.title.trim()
  const shortDescription = input.shortDescription.trim()
  if (countCourseCharacters(title) < 5 || countCourseCharacters(title) > 60) {
    throw new Error('Course title must be between 5 and 60 characters.')
  }
  if (
    countCourseCharacters(shortDescription) < 40
    || countCourseCharacters(shortDescription) > 160
  ) {
    throw new Error('Short description must be between 40 and 160 characters.')
  }
  const description = input.description.trim()
  if (countCourseCharacters(description) > 1000) {
    throw new Error('Course details must be 1000 characters or fewer.')
  }
  if (!input.categoryId) throw new Error('Choose a course category.')
  if (input.startDate && input.endDate && input.endDate < input.startDate) {
    throw new Error('Course end date must be on or after the start date.')
  }
  if (input.startDate && !isValidCourseDate(input.startDate)) {
    throw new Error('Enter a valid course start date.')
  }
  if (input.endDate && !isValidCourseDate(input.endDate)) {
    throw new Error('Enter a valid course end date.')
  }
  if (
    input.durationHours !== null
    && (!Number.isFinite(input.durationHours) || input.durationHours < 0)
  ) {
    throw new Error('Learning hours must be a non-negative number.')
  }
  if (
    !Number.isFinite(input.creditHours)
    || input.creditHours <= 0
    || input.creditHours > 999.99
    || Number(input.creditHours.toFixed(2)) !== input.creditHours
  ) {
    throw new Error('Enter course credit hours greater than 0, up to 999.99, with at most 2 decimal places.')
  }
  const durationMonths = calculateCourseDurationMonths(input.startDate, input.endDate)
  if (durationMonths !== input.durationMonths) {
    throw new Error('Course duration changed while saving. Review the course dates and try again.')
  }

  let uploadedPath: string | null = null
  if (input.thumbnailFile) {
    await validateCourseThumbnailFile(input.thumbnailFile)
    const image = courseThumbnailType(input.thumbnailFile)
    uploadedPath = `${input.createdBy}/${crypto.randomUUID()}.${image.extension}`
    const upload = await client.storage
      .from('course-thumbnails')
      .upload(uploadedPath, input.thumbnailFile, {
        cacheControl: '3600',
        contentType: image.mime,
        upsert: false,
      })
    if (upload.error) {
      throw new Error(`Course image upload failed: ${upload.error.message}`)
    }
  }

  const normalizedSlug = title
    .toLocaleLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
  const slug = normalizedSlug || `course-${crypto.randomUUID()}`
  const values = {
    title,
    slug,
    short_description: shortDescription,
    description,
    category_id: input.categoryId,
    duration_hours: input.durationHours,
    credit_hours: input.creditHours,
    start_date: input.startDate,
    end_date: input.endDate,
    duration_months: durationMonths,
    status: input.status,
    ...(uploadedPath ? { thumbnail_path: uploadedPath } : {}),
  }

  let courseId = input.courseId ?? ''
  let saveError: unknown = null
  if (input.courseId) {
    const update = await client
      .from('courses')
      .update(values)
      .eq('id', input.courseId)
      .select('id')
      .maybeSingle()
    saveError = update.error
    if (!update.error && typeof update.data?.id !== 'string') {
      saveError = new Error('The course could not be found or updated.')
    }
  } else {
    const insert = await client
      .from('courses')
      .insert({ ...values, created_by: input.createdBy })
      .select('id')
      .single()
    saveError = insert.error
    if (!insert.error) {
      if (typeof insert.data.id !== 'string') {
        saveError = new Error('The new course was saved without an ID.')
      } else {
        courseId = insert.data.id
      }
    }
  }

  if (saveError) {
    if (uploadedPath) {
      const cleanup = await removeUploadedThumbnail(client, uploadedPath)
      if (cleanup) {
        throw new Error(`${courseErrorMessage(saveError)} The unused image could not be removed: ${cleanup}`)
      }
    }
    throw new Error(courseErrorMessage(saveError))
  }

  let thumbnailCleanupWarning: string | null = null
  if (
    uploadedPath
    && input.previousThumbnailPath
    && input.previousThumbnailPath !== uploadedPath
  ) {
    const cleanup = await removeUploadedThumbnail(client, input.previousThumbnailPath)
    if (cleanup) {
      thumbnailCleanupWarning = `Course saved, but the previous image could not be removed: ${cleanup}`
    }
  }
  return { id: courseId, thumbnailCleanupWarning }
}

async function removeUploadedThumbnail(
  client: ReturnType<typeof requireClient>,
  path: string,
): Promise<string | null> {
  const result = await client.storage.from('course-thumbnails').remove([path])
  return result.error?.message ?? null
}

export async function publishManagedCourse(courseId: string): Promise<void> {
  const result = await requireClient()
    .from('courses')
    .update({ status: 'published' })
    .eq('id', courseId)
    .select('id')
    .maybeSingle()
  if (result.error) throw new Error(courseErrorMessage(result.error))
  if (!result.data) throw new Error('The course could not be found or published.')
}

export async function requestCourseEnrollment(
  courseId: string,
  studentId: string,
): Promise<void> {
  const result = await requireClient()
    .from('enrollments')
    .insert({ course_id: courseId, student_id: studentId, status: 'pending' })
  if (result.error) {
    if (result.error.code === '23505') {
      throw new Error('You have already requested or joined this course.')
    }
    throw result.error
  }
}

export async function saveCourseCategory(name: string): Promise<void> {
  const cleanName = name.trim()
  const slug = cleanName.toLocaleLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
  if (!slug) throw new Error('Enter a valid category name.')
  const result = await requireClient()
    .from('course_categories')
    .insert({ name: cleanName, slug })
  if (result.error) {
    if (result.error.code === '23505') throw new Error('That category already exists.')
    throw result.error
  }
}

export async function updateCourseTeacher(
  courseId: string,
  teacherId: string | null,
): Promise<void> {
  const result = await requireClient()
    .from('courses')
    .update({ teacher_id: teacherId })
    .eq('id', courseId)
    .select('id')
    .maybeSingle()
  if (result.error) throw result.error
  if (!result.data) throw new Error('The course could not be updated.')
}

export async function loadCourseStudentManagementRows(
  courseId: string,
): Promise<{
  students: Row[]
  enrolled: Row[]
  existingEnrollmentStudentIds: string[]
}> {
  const client = requireClient()
  const [studentResult, enrollmentResult] = await Promise.all([
    client
      .from('profiles')
      .select('id,full_name,email,unique_code')
      .eq('role', 'student')
      .eq('approval_status', 'approved')
      .order('full_name'),
    client
      .from('enrollments')
      .select('id,student_id,status,student:profiles!enrollments_student_id_fkey(full_name,email,unique_code)')
      .eq('course_id', courseId),
  ])
  if (studentResult.error) throw studentResult.error
  if (enrollmentResult.error) throw enrollmentResult.error
  const enrollments = rowsFrom(enrollmentResult.data)
  return {
    students: rowsFrom(studentResult.data),
    enrolled: enrollments.filter((enrollment) => enrollment.status === 'approved'),
    existingEnrollmentStudentIds: enrollments.flatMap((enrollment) =>
      typeof enrollment.student_id === 'string' ? [enrollment.student_id] : [],
    ),
  }
}

export async function addApprovedStudentToCourse(input: {
  courseId: string
  studentId: string
  adminId: string
}): Promise<void> {
  const result = await requireClient()
    .from('enrollments')
    .insert({
      course_id: input.courseId,
      student_id: input.studentId,
      status: 'approved',
      reviewed_by: input.adminId,
      reviewed_at: new Date().toISOString(),
    })
  if (result.error) {
    if (result.error.code === '23505') {
      throw new Error('This student is already enrolled in the course.')
    }
    throw result.error
  }
}

export async function removeStudentFromCourse(enrollmentId: string): Promise<void> {
  const result = await requireClient()
    .from('enrollments')
    .delete()
    .eq('id', enrollmentId)
    .select('id')
    .maybeSingle()
  if (result.error) throw result.error
  if (!result.data) throw new Error('The student enrollment could not be found or removed.')
}

export async function createCourseCategoryUpdate(input: {
  courseTitle: string
  shortDescription: string
  startDate: string | null
  endDate: string | null
  durationMonths: number | null
  adminId: string
}): Promise<void> {
  const dates = input.startDate && input.endDate
    ? `Course dates: ${input.startDate} to ${input.endDate}.`
    : input.startDate
      ? `Course start date: ${input.startDate}.`
      : input.endDate
        ? `Course end date: ${input.endDate}.`
        : 'Course dates will be announced.'
  const duration = input.durationMonths === null
    ? 'Duration: to be announced.'
    : `Duration: ${input.durationMonths} ${input.durationMonths === 1 ? 'Month' : 'Months'}.`
  await createAnnouncement({
    authorId: input.adminId,
    authorRole: 'admin',
    scope: 'students_only',
    batchId: null,
    category: 'class_update',
    title: `New course: ${input.courseTitle}`,
    body: `${input.shortDescription}\n\n${dates} ${duration} Enrollment access is granted only after course publication and approval.`,
    isPinned: false,
    expiresAt: null,
  })
}
