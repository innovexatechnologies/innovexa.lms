import { supabase } from '../lib/supabase'

export interface LearningCalendarItem {
  id: string
  kind: 'event' | 'deadline'
  title: string
  description: string
  course_id: string | null
  course_title: string | null
  starts_at: string
  ends_at: string | null
  status: string | null
  assessment_type: 'assignment' | 'project' | 'quiz' | 'test' | null
  completion_status: 'submitted' | 'graded' | 'pending' | 'overdue' | null
  graded_count: number
  pending_count: number
  submitted_count: number
}

export interface CalendarCourseTimeline {
  id: string
  title: string
  startDate: string | null
  endDate: string | null
  durationMonths: number | null
}

export interface LearningNotification {
  id: string
  title: string
  body: string
  link_path: string | null
  created_at: string
  read_at: string | null
}

export interface LearningCourseProgress {
  course_id: string
  course_title: string
  category: string
  lessons_completed: number
  lessons_total: number
  assessments_submitted: number
  assessments_total: number
  completed_items: number
  total_items: number
  percentage: number
  is_complete: boolean
}

export interface TeacherStudentProgress {
  course_id: string
  course_title: string
  student_id: string
  student_name: string
  student_email: string
  student_unique_code: string | null
  lessons_completed: number
  lessons_total: number
  assessments_submitted: number
  assessments_total: number
  awaiting_review: number
  graded_count: number
  average_percentage: number | null
  percentage: number
}

export interface TeacherProgressCourse {
  id: string
  title: string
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

function isAssessmentType(
  value: unknown,
): value is 'assignment' | 'project' | 'quiz' | 'test' {
  return value === 'assignment'
    || value === 'project'
    || value === 'quiz'
    || value === 'test'
}

function requireClient() {
  if (!supabase) throw new Error('Supabase is not configured.')
  return supabase
}

export async function loadLearningCalendar(
  role: 'teacher' | 'student',
  userId: string,
): Promise<{ items: LearningCalendarItem[]; courses: CalendarCourseTimeline[] }> {
  const client = requireClient()
  const [events, deadlines, submissions, courseResult] = await Promise.all([
    client
      .from('calendar_events')
      .select('id,title,description,course_id,starts_at,ends_at,course:courses(title)')
      .order('starts_at'),
    client
      .from('assessments')
      .select('id,title,description,batch_id,due_at,status,type,course:courses!assessments_batch_id_fkey(title)')
      .not('due_at', 'is', null)
      .eq('status', 'published')
      .order('due_at'),
    (() => {
      let query = client
        .from('assessment_submissions')
        .select('assessment_id,status,attempt_number')
      if (role === 'student') query = query.eq('student_id', userId)
      return query
    })(),
    (async () => {
      if (role === 'teacher') {
        return client
          .from('courses')
          .select('id,title,start_date,end_date,duration_months')
          .eq('teacher_id', userId)
          .order('title')
      }
      const enrollmentResult = await client
        .from('enrollments')
        .select('course_id')
        .eq('student_id', userId)
        .eq('status', 'approved')
      if (enrollmentResult.error) throw enrollmentResult.error
      const courseIds = rowsFrom(enrollmentResult.data).flatMap((row) =>
        typeof row.course_id === 'string' ? [row.course_id] : [],
      )
      if (!courseIds.length) return { data: [], error: null }
      return client
        .from('courses')
        .select('id,title,start_date,end_date,duration_months')
        .in('id', courseIds)
        .order('title')
    })(),
  ])
  if (events.error) throw events.error
  if (deadlines.error) throw deadlines.error
  if (submissions.error) throw submissions.error
  if (courseResult.error) throw courseResult.error

  const latestStudentSubmission = new Map<string, {
    attemptNumber: number
    status: string
  }>()
  const submissionCounts = new Map<string, {
    graded: number
    pending: number
    submitted: number
  }>()
  for (const row of rowsFrom(submissions.data)) {
    if (typeof row.assessment_id !== 'string' || typeof row.status !== 'string') continue
    const counts = submissionCounts.get(row.assessment_id) ?? {
      graded: 0,
      pending: 0,
      submitted: 0,
    }
    if (row.status === 'graded') counts.graded += 1
    else counts.pending += 1
    if (row.status === 'submitted') counts.submitted += 1
    submissionCounts.set(row.assessment_id, counts)

    if (role === 'student') {
      const attemptNumber = typeof row.attempt_number === 'number' ? row.attempt_number : 0
      const current = latestStudentSubmission.get(row.assessment_id)
      if (!current || attemptNumber >= current.attemptNumber) {
        latestStudentSubmission.set(row.assessment_id, {
          attemptNumber,
          status: row.status,
        })
      }
    }
  }

  const eventItems = rowsFrom(events.data).flatMap((row) => {
    if (
      typeof row.id !== 'string'
      || typeof row.title !== 'string'
      || typeof row.starts_at !== 'string'
    ) return []
    const course = relation(row.course)
    return [{
      id: row.id,
      kind: 'event' as const,
      title: row.title,
      description: typeof row.description === 'string' ? row.description : '',
      course_id: typeof row.course_id === 'string' ? row.course_id : null,
      course_title: typeof course?.title === 'string' ? course.title : null,
      starts_at: row.starts_at,
      ends_at: typeof row.ends_at === 'string' ? row.ends_at : null,
      status: null,
      assessment_type: null,
      completion_status: null,
      graded_count: 0,
      pending_count: 0,
      submitted_count: 0,
    }]
  })

  const deadlineItems = rowsFrom(deadlines.data).flatMap((row) => {
    if (
      typeof row.id !== 'string'
      || typeof row.title !== 'string'
      || typeof row.batch_id !== 'string'
      || typeof row.due_at !== 'string'
    ) return []
    const course = relation(row.course)
    const counts = submissionCounts.get(row.id) ?? {
      graded: 0,
      pending: 0,
      submitted: 0,
    }
    const latestStatus = latestStudentSubmission.get(row.id)?.status
    let completionStatus: LearningCalendarItem['completion_status'] = null
    if (role === 'student') {
      if (latestStatus === 'graded') completionStatus = 'graded'
      else if (latestStatus === 'submitted') completionStatus = 'submitted'
      else if (latestStatus === 'expired') completionStatus = 'overdue'
      else if (latestStatus === 'draft' || latestStatus === 'returned') {
        completionStatus = 'pending'
      } else if (new Date(row.due_at).getTime() < Date.now()) {
        completionStatus = 'overdue'
      } else {
        completionStatus = 'pending'
      }
    }
    const assessmentType = isAssessmentType(row.type) ? row.type : null
    return [{
      id: row.id,
      kind: 'deadline' as const,
      title: row.title,
      description: typeof row.description === 'string' ? row.description : '',
      course_id: row.batch_id,
      course_title: typeof course?.title === 'string' ? course.title : null,
      starts_at: row.due_at,
      ends_at: null,
      status: typeof row.status === 'string' ? row.status : null,
      assessment_type: assessmentType,
      completion_status: completionStatus,
      graded_count: counts.graded,
      pending_count: counts.pending,
      submitted_count: counts.submitted,
    }]
  })

  const courses = rowsFrom(courseResult.data).flatMap((row) => {
    if (typeof row.id !== 'string' || typeof row.title !== 'string') return []
    return [{
      id: row.id,
      title: row.title,
      startDate:
        typeof row.start_date === 'string' ? row.start_date : null,
      endDate:
        typeof row.end_date === 'string' ? row.end_date : null,
      durationMonths:
        typeof row.duration_months === 'number' ? row.duration_months : null,
    }]
  })

  return {
    items: [...eventItems, ...deadlineItems].sort(
      (left, right) => left.starts_at.localeCompare(right.starts_at),
    ),
    courses,
  }
}

export async function loadLearningNotifications(userId: string): Promise<LearningNotification[]> {
  const result = await requireClient()
    .from('notifications')
    .select('id,title,body,link_path,created_at,read_at')
    .eq('recipient_id', userId)
    .order('created_at', { ascending: false })
  if (result.error) throw result.error
  return rowsFrom(result.data).flatMap((row) => {
    if (
      typeof row.id !== 'string'
      || typeof row.title !== 'string'
      || typeof row.body !== 'string'
      || typeof row.created_at !== 'string'
    ) return []
    return [{
      id: row.id,
      title: row.title,
      body: row.body,
      link_path:
        typeof row.link_path === 'string'
        && row.link_path.startsWith('/')
        && !row.link_path.startsWith('//')
          ? row.link_path
          : null,
      created_at: row.created_at,
      read_at: typeof row.read_at === 'string' ? row.read_at : null,
    }]
  })
}

export async function loadUnreadNotificationCount(userId: string): Promise<number> {
  const result = await requireClient()
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('recipient_id', userId)
    .is('read_at', null)
  if (result.error) throw result.error
  return result.count ?? 0
}

export async function markLearningNotificationRead(notificationId: string): Promise<void> {
  const result = await requireClient().rpc('mark_notification_read', {
    p_notification_id: notificationId,
  })
  if (result.error) throw result.error
  if (result.data !== true) {
    throw new Error('The notification could not be found or marked as read.')
  }
}

export async function loadStudentCourseProgress(
  studentId: string,
): Promise<LearningCourseProgress[]> {
  const client = requireClient()
  const enrollmentResult = await client
    .from('enrollments')
    .select('course_id')
    .eq('student_id', studentId)
    .eq('status', 'approved')
  if (enrollmentResult.error) throw enrollmentResult.error
  const courseIds = [...new Set(rowsFrom(enrollmentResult.data).flatMap((row) =>
    typeof row.course_id === 'string' ? [row.course_id] : [],
  ))]
  if (!courseIds.length) return []

  const courseResult = await client
    .from('courses')
    .select('id,title,category:course_categories(name)')
    .in('id', courseIds)
    .order('title')
  if (courseResult.error) throw courseResult.error
  const courses = rowsFrom(courseResult.data).flatMap((row) => {
    if (typeof row.id !== 'string' || typeof row.title !== 'string') return []
    const category = relation(row.category)
    return [{
      id: row.id,
      title: row.title,
      category: typeof category?.name === 'string' ? category.name : 'Course',
    }]
  })
  const visibleCourseIds = courses.map((course) => course.id)
  if (!visibleCourseIds.length) return []

  const moduleResult = await client
    .from('modules')
    .select('id,course_id')
    .in('course_id', visibleCourseIds)
  if (moduleResult.error) throw moduleResult.error
  const modules = rowsFrom(moduleResult.data).filter(
    (row) => typeof row.id === 'string' && typeof row.course_id === 'string',
  )
  const moduleIds = modules.flatMap((row) => typeof row.id === 'string' ? [row.id] : [])
  const lessonsResult = moduleIds.length
    ? await client
        .from('lessons')
        .select('id,module_id')
        .in('module_id', moduleIds)
        .eq('is_published', true)
    : { data: [], error: null }
  if (lessonsResult.error) throw lessonsResult.error
  const lessons = rowsFrom(lessonsResult.data).filter(
    (row) => typeof row.id === 'string' && typeof row.module_id === 'string',
  )
  const lessonIds = lessons.flatMap((row) => typeof row.id === 'string' ? [row.id] : [])
  const progressResult = lessonIds.length
    ? await client
        .from('lesson_progress')
        .select('lesson_id,completed_at')
        .eq('student_id', studentId)
        .in('lesson_id', lessonIds)
    : { data: [], error: null }
  if (progressResult.error) throw progressResult.error
  const completedLessonIds = new Set(rowsFrom(progressResult.data)
    .filter((row) => typeof row.completed_at === 'string')
    .flatMap((row) => typeof row.lesson_id === 'string' ? [row.lesson_id] : []))

  const assessmentResult = await client
    .from('assessments')
    .select('id,batch_id')
    .in('batch_id', visibleCourseIds)
    .eq('status', 'published')
  if (assessmentResult.error) throw assessmentResult.error
  const assessments = rowsFrom(assessmentResult.data).filter(
    (row) => typeof row.id === 'string' && typeof row.batch_id === 'string',
  )
  const assessmentIds = assessments.flatMap((row) => typeof row.id === 'string' ? [row.id] : [])
  const submissionResult = assessmentIds.length
    ? await client
        .from('assessment_submissions')
        .select('assessment_id,status,submitted_at')
        .eq('student_id', studentId)
        .in('assessment_id', assessmentIds)
    : { data: [], error: null }
  if (submissionResult.error) throw submissionResult.error
  const submittedAssessmentIds = new Set(rowsFrom(submissionResult.data)
    .filter((row) =>
      typeof row.submitted_at === 'string'
      && ['submitted', 'expired', 'graded', 'returned'].includes(String(row.status)),
    )
    .flatMap((row) => typeof row.assessment_id === 'string' ? [row.assessment_id] : []))

  return courses.map((course) => {
    const courseModuleIds = new Set(modules.flatMap((row) =>
      row.course_id === course.id && typeof row.id === 'string' ? [row.id] : [],
    ))
    const courseLessonIds = lessons.flatMap((row) =>
      courseModuleIds.has(String(row.module_id)) && typeof row.id === 'string' ? [row.id] : [],
    )
    const courseAssessmentIds = assessments.flatMap((row) =>
      row.batch_id === course.id && typeof row.id === 'string' ? [row.id] : [],
    )
    const lessonsCompleted = courseLessonIds.filter((id) => completedLessonIds.has(id)).length
    const assessmentsSubmitted = courseAssessmentIds.filter(
      (id) => submittedAssessmentIds.has(id),
    ).length
    const completedItems = lessonsCompleted + assessmentsSubmitted
    const totalItems = courseLessonIds.length + courseAssessmentIds.length
    return {
      course_id: course.id,
      course_title: course.title,
      category: course.category,
      lessons_completed: lessonsCompleted,
      lessons_total: courseLessonIds.length,
      assessments_submitted: assessmentsSubmitted,
      assessments_total: courseAssessmentIds.length,
      completed_items: completedItems,
      total_items: totalItems,
      percentage: totalItems ? Math.round((completedItems / totalItems) * 100) : 0,
      is_complete: totalItems > 0 && completedItems === totalItems,
    }
  })
}

export async function loadTeacherStudentProgress(
  teacherId: string,
): Promise<{ courses: TeacherProgressCourse[]; students: TeacherStudentProgress[] }> {
  const client = requireClient()
  const courseResult = await client
    .from('courses')
    .select('id,title')
    .eq('teacher_id', teacherId)
    .order('title')
  if (courseResult.error) throw courseResult.error
  const courses = rowsFrom(courseResult.data).flatMap((row) =>
    typeof row.id === 'string' && typeof row.title === 'string'
      ? [{ id: row.id, title: row.title }]
      : [],
  )
  const courseIds = courses.flatMap((course) => typeof course.id === 'string' ? [course.id] : [])
  if (!courseIds.length) return { courses, students: [] }

  const enrollmentResult = await client
    .from('enrollments')
    .select('course_id,student_id,student:profiles!enrollments_student_id_fkey(full_name,email,unique_code)')
    .in('course_id', courseIds)
    .eq('status', 'approved')
  if (enrollmentResult.error) throw enrollmentResult.error
  const enrollments = rowsFrom(enrollmentResult.data).flatMap((row) => {
    const student = relation(row.student)
    if (
      typeof row.course_id !== 'string'
      || typeof row.student_id !== 'string'
      || typeof student?.full_name !== 'string'
      || typeof student.email !== 'string'
    ) return []
    return [{
      course_id: row.course_id,
      student_id: row.student_id,
      student_name: student.full_name,
      student_email: student.email,
      student_unique_code: typeof student.unique_code === 'string' ? student.unique_code : null,
    }]
  })
  if (!enrollments.length) return { courses, students: [] }

  const moduleResult = await client
    .from('modules')
    .select('id,course_id')
    .in('course_id', courseIds)
  if (moduleResult.error) throw moduleResult.error
  const modules = rowsFrom(moduleResult.data).filter(
    (row) => typeof row.id === 'string' && typeof row.course_id === 'string',
  )
  const moduleIds = modules.flatMap((row) => typeof row.id === 'string' ? [row.id] : [])
  const lessonResult = moduleIds.length
    ? await client
        .from('lessons')
        .select('id,module_id')
        .in('module_id', moduleIds)
        .eq('is_published', true)
    : { data: [], error: null }
  if (lessonResult.error) throw lessonResult.error
  const lessons = rowsFrom(lessonResult.data).filter(
    (row) => typeof row.id === 'string' && typeof row.module_id === 'string',
  )
  const lessonIds = lessons.flatMap((row) => typeof row.id === 'string' ? [row.id] : [])
  const progressResult = lessonIds.length
    ? await client
        .from('lesson_progress')
        .select('lesson_id,student_id,completed_at')
        .in('lesson_id', lessonIds)
        .in('student_id', [...new Set(enrollments.map((row) => row.student_id))])
    : { data: [], error: null }
  if (progressResult.error) throw progressResult.error
  const completedLessons = new Set(rowsFrom(progressResult.data)
    .filter((row) => typeof row.completed_at === 'string')
    .map((row) => `${String(row.student_id)}:${String(row.lesson_id)}`))

  const assessmentResult = await client
    .from('assessments')
    .select('id,batch_id,total_marks')
    .in('batch_id', courseIds)
    .eq('status', 'published')
  if (assessmentResult.error) throw assessmentResult.error
  const assessments = rowsFrom(assessmentResult.data).flatMap((row) =>
    typeof row.id === 'string'
      && typeof row.batch_id === 'string'
      && typeof row.total_marks === 'number'
      ? [{ id: row.id, batch_id: row.batch_id, total_marks: row.total_marks }]
      : [],
  )
  const assessmentIds = assessments.flatMap((row) => typeof row.id === 'string' ? [row.id] : [])
  const submissionResult = assessmentIds.length
    ? await client
        .from('assessment_submissions')
        .select('assessment_id,student_id,attempt_number,status,submitted_at,total_score')
        .in('assessment_id', assessmentIds)
        .in('student_id', [...new Set(enrollments.map((row) => row.student_id))])
    : { data: [], error: null }
  if (submissionResult.error) throw submissionResult.error

  const latestSubmissions = new Map<string, Row>()
  for (const row of rowsFrom(submissionResult.data)) {
    if (
      typeof row.assessment_id !== 'string'
      || typeof row.student_id !== 'string'
      || typeof row.attempt_number !== 'number'
    ) continue
    const key = `${row.student_id}:${row.assessment_id}`
    const current = latestSubmissions.get(key)
    if (!current || Number(current.attempt_number) < row.attempt_number) {
      latestSubmissions.set(key, row)
    }
  }

  const students = enrollments.map((enrollment) => {
    const course = courses.find((row) => row.id === enrollment.course_id)
    const courseModuleIds = new Set(modules.flatMap((row) =>
      row.course_id === enrollment.course_id && typeof row.id === 'string' ? [row.id] : [],
    ))
    const courseLessonIds = lessons.flatMap((row) =>
      courseModuleIds.has(String(row.module_id)) && typeof row.id === 'string' ? [row.id] : [],
    )
    const courseAssessments = assessments.filter((row) => row.batch_id === enrollment.course_id)
    const lessonsCompleted = courseLessonIds.filter(
      (lessonId) => completedLessons.has(`${enrollment.student_id}:${lessonId}`),
    ).length
    const submissions = courseAssessments.flatMap((assessment) => {
      const row = latestSubmissions.get(`${enrollment.student_id}:${String(assessment.id)}`)
      return row ? [{ assessment, row }] : []
    })
    const submitted = submissions.filter(({ row }) =>
      typeof row.submitted_at === 'string'
      && ['submitted', 'expired', 'graded', 'returned'].includes(String(row.status)),
    )
    const graded = submissions.filter(({ assessment, row }) =>
      row.status === 'graded'
      && typeof row.total_score === 'number'
      && assessment.total_marks > 0,
    )
    const gradedPoints = graded.reduce(
      (total, item) => total + Number(item.row.total_score),
      0,
    )
    const gradedMaximum = graded.reduce(
      (total, item) => total + Number(item.assessment.total_marks),
      0,
    )
    const totalItems = courseLessonIds.length + courseAssessments.length
    const completedItems = lessonsCompleted + submitted.length
    return {
      course_id: enrollment.course_id,
      course_title: typeof course?.title === 'string' ? course.title : 'Course',
      student_id: enrollment.student_id,
      student_name: enrollment.student_name,
      student_email: enrollment.student_email,
      student_unique_code: enrollment.student_unique_code,
      lessons_completed: lessonsCompleted,
      lessons_total: courseLessonIds.length,
      assessments_submitted: submitted.length,
      assessments_total: courseAssessments.length,
      awaiting_review: submissions.filter(({ row }) =>
        ['submitted', 'expired'].includes(String(row.status)),
      ).length,
      graded_count: graded.length,
      average_percentage: gradedMaximum ? Math.round((gradedPoints / gradedMaximum) * 100) : null,
      percentage: totalItems ? Math.round((completedItems / totalItems) * 100) : 0,
    }
  })
  return { courses, students }
}
