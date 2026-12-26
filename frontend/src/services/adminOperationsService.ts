import { supabase } from '../lib/supabase'

export interface AdminCalendarItem {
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
  graded_count: number
  pending_count: number
  submitted_count: number
  completion_status: 'submitted' | 'graded' | 'pending' | 'overdue' | null
}

export interface CalendarCourseTimeline {
  id: string
  title: string
  startDate: string | null
  endDate: string | null
  durationMonths: number | null
}

export interface InstituteSetting {
  key: string
  value: unknown
  updated_at: string
}

export interface AdminNotification {
  id: string
  title: string
  body: string
  link_path: string | null
  created_at: string
  read_at: string | null
  created_by: string | null
  recipient_id: string
  recipient_name: string
  recipient_email: string
  recipient_role: 'student' | 'teacher'
  recipient_unique_code: string | null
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

export async function loadAdminCalendar(): Promise<AdminCalendarItem[]> {
  const client = requireClient()
  const [eventResult, deadlineResult, submissionResult] = await Promise.all([
    client
      .from('calendar_events')
      .select('id,title,description,course_id,starts_at,ends_at,course:courses(title)')
      .order('starts_at'),
    client
      .from('assessments')
      .select('id,title,description,batch_id,due_at,status,type,course:courses!assessments_batch_id_fkey(title)')
      .not('due_at', 'is', null)
      .order('due_at'),
    client
      .from('assessment_submissions')
      .select('assessment_id,status'),
  ])
  if (eventResult.error) throw eventResult.error
  if (deadlineResult.error) throw deadlineResult.error
  if (submissionResult.error) throw submissionResult.error

  const submissionCounts = new Map<string, {
    graded: number
    pending: number
    submitted: number
  }>()
  for (const row of rowsFrom(submissionResult.data)) {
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
  }

  const events: AdminCalendarItem[] = rowsFrom(eventResult.data).flatMap((row) => {
    if (
      typeof row.id !== 'string'
      || typeof row.title !== 'string'
      || typeof row.starts_at !== 'string'
    ) return []
    const course = relation(row.course)
    return [{
      id: row.id,
      kind: 'event',
      title: row.title,
      description: typeof row.description === 'string' ? row.description : '',
      course_id: typeof row.course_id === 'string' ? row.course_id : null,
      course_title: typeof course?.title === 'string' ? course.title : null,
      starts_at: row.starts_at,
      ends_at: typeof row.ends_at === 'string' ? row.ends_at : null,
      status: null,
      assessment_type: null,
      graded_count: 0,
      pending_count: 0,
      submitted_count: 0,
      completion_status: null,
    }]
  })

  const deadlines: AdminCalendarItem[] = rowsFrom(deadlineResult.data).flatMap((row) => {
    if (
      typeof row.id !== 'string'
      || typeof row.title !== 'string'
      || typeof row.due_at !== 'string'
      || typeof row.batch_id !== 'string'
    ) return []
    const course = relation(row.course)
    const counts = submissionCounts.get(row.id) ?? {
      graded: 0,
      pending: 0,
      submitted: 0,
    }
    const assessmentType = row.type
    return [{
      id: row.id,
      kind: 'deadline',
      title: row.title,
      description: typeof row.description === 'string' ? row.description : '',
      course_id: row.batch_id,
      course_title: typeof course?.title === 'string' ? course.title : null,
      starts_at: row.due_at,
      ends_at: null,
      status: typeof row.status === 'string' ? row.status : null,
      assessment_type:
        assessmentType === 'assignment'
        || assessmentType === 'project'
        || assessmentType === 'quiz'
        || assessmentType === 'test'
          ? assessmentType
          : null,
      graded_count: counts.graded,
      pending_count: counts.pending,
      submitted_count: counts.submitted,
      completion_status: null,
    }]
  })

  return [...events, ...deadlines].sort(
    (left, right) => left.starts_at.localeCompare(right.starts_at),
  )
}

export async function loadAdminCalendarCourses(): Promise<CalendarCourseTimeline[]> {
  const result = await requireClient()
    .from('courses')
    .select('id,title,start_date,end_date,duration_months')
    .order('title')
  if (result.error) throw result.error
  return rowsFrom(result.data).flatMap((row) =>
    typeof row.id === 'string' && typeof row.title === 'string'
      ? [{
          id: row.id,
          title: row.title,
          startDate:
            typeof row.start_date === 'string' ? row.start_date : null,
          endDate:
            typeof row.end_date === 'string' ? row.end_date : null,
          durationMonths:
            typeof row.duration_months === 'number' ? row.duration_months : null,
        }]
      : [],
  )
}

export async function saveAdminCalendarEvent(input: {
  id?: string
  title: string
  description: string
  courseId: string | null
  startsAt: string
  endsAt: string | null
  createdBy: string
}) {
  const client = requireClient()
  const values = {
    title: input.title.trim(),
    description: input.description.trim(),
    course_id: input.courseId,
    starts_at: input.startsAt,
    ends_at: input.endsAt,
  }
  const query = input.id
    ? client.from('calendar_events').update(values).eq('id', input.id)
    : client.from('calendar_events').insert({ ...values, created_by: input.createdBy })
  const result = await query.select('id').maybeSingle()
  if (result.error) throw result.error
  if (!result.data) throw new Error('The calendar event was not saved.')
}

export async function deleteAdminCalendarEvent(eventId: string) {
  const result = await requireClient()
    .from('calendar_events')
    .delete()
    .eq('id', eventId)
    .select('id')
    .maybeSingle()
  if (result.error) throw result.error
  if (!result.data) throw new Error('The calendar event could not be found or deleted.')
}

export async function loadInstituteSettings(): Promise<InstituteSetting[]> {
  const result = await requireClient()
    .from('institute_settings')
    .select('key,value,updated_at')
    .order('key')
  if (result.error) throw result.error
  return rowsFrom(result.data).flatMap((row) =>
    typeof row.key === 'string' && typeof row.updated_at === 'string'
      ? [{ key: row.key, value: row.value, updated_at: row.updated_at }]
      : [],
  )
}

export async function saveInstituteSetting(
  key: string,
  value: unknown,
  updatedBy: string,
) {
  const result = await requireClient()
    .from('institute_settings')
    .upsert({ key: key.trim(), value, updated_by: updatedBy }, { onConflict: 'key' })
    .select('key')
    .maybeSingle()
  if (result.error) throw result.error
  if (!result.data) throw new Error('The institute setting was not saved.')
}

export async function deleteInstituteSetting(key: string) {
  const result = await requireClient()
    .from('institute_settings')
    .delete()
    .eq('key', key)
    .select('key')
    .maybeSingle()
  if (result.error) throw result.error
  if (!result.data) throw new Error('The institute setting could not be found or deleted.')
}

export async function loadAdminNotifications(): Promise<AdminNotification[]> {
  const result = await requireClient()
    .from('notifications')
    .select(`
      id,title,body,link_path,created_at,read_at,created_by,recipient_id,
      recipient:profiles!notifications_recipient_id_fkey(full_name,email,role,unique_code)
    `)
    .order('created_at', { ascending: false })
  if (result.error) throw result.error
  return rowsFrom(result.data).flatMap((row) => {
    const recipient = relation(row.recipient)
    if (
      typeof row.id !== 'string'
      || typeof row.title !== 'string'
      || typeof row.body !== 'string'
      || typeof row.created_at !== 'string'
      || typeof row.recipient_id !== 'string'
      || typeof recipient?.full_name !== 'string'
      || typeof recipient.email !== 'string'
      || (recipient.role !== 'student' && recipient.role !== 'teacher')
    ) return []
    return [{
      id: row.id,
      title: row.title,
      body: row.body,
      link_path: typeof row.link_path === 'string' ? row.link_path : null,
      created_at: row.created_at,
      read_at: typeof row.read_at === 'string' ? row.read_at : null,
      created_by: typeof row.created_by === 'string' ? row.created_by : null,
      recipient_id: row.recipient_id,
      recipient_name: recipient.full_name,
      recipient_email: recipient.email,
      recipient_role: recipient.role,
      recipient_unique_code:
        typeof recipient.unique_code === 'string' ? recipient.unique_code : null,
    }]
  })
}

export async function loadAdminUnreadNotificationCount(): Promise<number> {
  const result = await requireClient()
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .is('read_at', null)
  if (result.error) throw result.error
  return result.count ?? 0
}

export async function sendAdminNotification(input: {
  title: string
  body: string
  audience: 'student' | 'teacher' | 'all'
  linkPath: string | null
}) {
  const result = await requireClient().rpc('send_admin_notification', {
    p_title: input.title,
    p_body: input.body,
    p_audience: input.audience,
    p_link_path: input.linkPath,
  })
  if (result.error) throw result.error
  if (typeof result.data !== 'number') {
    throw new Error('Notification delivery did not return a recipient count.')
  }
  return result.data
}

export async function deleteAdminNotification(notificationId: string) {
  const result = await requireClient()
    .from('notifications')
    .delete()
    .eq('id', notificationId)
    .select('id')
    .maybeSingle()
  if (result.error) throw result.error
  if (!result.data) throw new Error('The notification could not be found or deleted.')
}
