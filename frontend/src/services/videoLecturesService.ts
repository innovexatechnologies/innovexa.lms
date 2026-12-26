import { supabase, supabaseConfigurationError, type PortalRole } from '../lib/supabase'

const VIDEO_LECTURE_COVER_BUCKET = 'video-lecture-covers'
const MAX_COVER_SIZE = 2 * 1024 * 1024
const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/

export type VideoLectureStatus = 'draft' | 'published' | 'archived'
export type VideoLectureStatusFilter = 'all' | VideoLectureStatus

export interface VideoLectureCourse {
  id: string
  title: string
  categoryName: string
  teacherId: string | null
  teacherName: string | null
  teacherUniqueCode: string | null
}

export interface VideoLecture {
  id: string
  course_id: string
  teacher_id: string
  title: string
  short_description: string
  topic: string | null
  lecture_date: string
  duration_minutes: number | null
  youtube_url: string
  thumbnail_path: string | null
  thumbnail_url: string | null
  status: VideoLectureStatus
  updated_at: string
  course_title: string | null
  category_name: string | null
  teacher_name: string | null
  teacher_unique_code: string | null
}

export interface AdminVideoLectureCourse extends VideoLectureCourse {
  published_count: number
  draft_count: number
  archived_count: number
  last_updated_at: string | null
}

export interface VideoLectureSaveInput {
  actorId: string
  actorRole: 'admin' | 'teacher'
  id?: string
  courseId: string
  teacherId: string
  title: string
  shortDescription: string
  topic: string | null
  lectureDate: string
  durationMinutes: number | null
  youtubeUrl: string
  status: VideoLectureStatus
  coverFile: File | null
  clearCover: boolean
  previousCoverPath: string | null
}

interface Row {
  [key: string]: unknown
}

function requireClient() {
  if (!supabase) {
    throw new Error(supabaseConfigurationError ?? 'Supabase is not configured.')
  }
  return supabase
}

function isRow(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function relation(value: unknown): Row | null {
  if (Array.isArray(value)) return isRow(value[0]) ? value[0] : null
  return isRow(value) ? value : null
}

function rowsFrom(value: unknown): Row[] {
  return Array.isArray(value) ? value.filter(isRow) : []
}

function isVideoLectureStatus(value: unknown): value is VideoLectureStatus {
  return value === 'draft' || value === 'published' || value === 'archived'
}

export function extractYouTubeVideoId(input: string): string | null {
  try {
    const url = new URL(input.trim())
    if (
      url.protocol !== 'https:'
      || url.username
      || url.password
      || url.port
    ) return null

    const hostname = url.hostname.toLowerCase()
    let videoId: string | null = null
    if (hostname === 'youtu.be' || hostname === 'www.youtu.be') {
      videoId = url.pathname.split('/').filter(Boolean)[0] ?? null
    } else if (
      hostname === 'youtube.com'
      || hostname === 'www.youtube.com'
      || hostname === 'm.youtube.com'
    ) {
      if (url.pathname === '/watch') {
        videoId = url.searchParams.get('v')
      } else {
        videoId = url.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)\/?$/)?.[1] ?? null
      }
    }

    return videoId && VIDEO_ID_PATTERN.test(videoId) ? videoId : null
  } catch {
    return null
  }
}

export function validateYouTubeUrl(input: string): string {
  const videoId = extractYouTubeVideoId(input)
  if (!videoId) {
    throw new Error('Enter a valid HTTPS YouTube watch, youtu.be, embed, or shorts URL.')
  }
  return `https://www.youtube.com/watch?v=${videoId}`
}

export function youtubeThumbnailUrl(input: string): string | null {
  const videoId = extractYouTubeVideoId(input)
  return videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : null
}

export function validateVideoLectureCover(file: File): string {
  if (file.size === 0) throw new Error('Choose a non-empty cover image.')
  if (file.size > MAX_COVER_SIZE) throw new Error('Cover images must be 2 MB or smaller.')

  switch (file.type) {
    case 'image/jpeg':
      return 'jpg'
    case 'image/png':
      return 'png'
    case 'image/webp':
      return 'webp'
    default:
      throw new Error('Choose a JPEG, PNG, or WebP cover image.')
  }
}

export function getVideoLectureCoverUrl(path: string): string {
  return requireClient()
    .storage
    .from(VIDEO_LECTURE_COVER_BUCKET)
    .getPublicUrl(path)
    .data.publicUrl
}

function parseCourseOptions(value: unknown, includeTeacher: boolean): VideoLectureCourse[] {
  return rowsFrom(value).flatMap((row) => {
    if (typeof row.id !== 'string' || typeof row.title !== 'string') return []
    const category = relation(row.category)
    const teacher = relation(row.teacher)
    return [{
      id: row.id,
      title: row.title,
      categoryName: typeof category?.name === 'string' ? category.name : 'Course',
      teacherId: includeTeacher && typeof row.teacher_id === 'string' ? row.teacher_id : null,
      teacherName: includeTeacher && typeof teacher?.full_name === 'string'
        ? teacher.full_name
        : null,
      teacherUniqueCode: includeTeacher && typeof teacher?.unique_code === 'string'
        ? teacher.unique_code
        : null,
    }]
  })
}

export async function loadVideoLectureCourses(
  role: PortalRole,
  userId: string,
): Promise<VideoLectureCourse[]> {
  const client = requireClient()

  if (role === 'student') {
    const enrollmentResult = await client
      .from('enrollments')
      .select('course_id')
      .eq('student_id', userId)
      .eq('status', 'approved')
    if (enrollmentResult.error) throw enrollmentResult.error
    const courseIds = rowsFrom(enrollmentResult.data).flatMap((row) =>
      typeof row.course_id === 'string' ? [row.course_id] : [],
    )
    if (!courseIds.length) return []

    const result = await client
      .from('courses')
      .select('id,title,category:course_categories(name)')
      .in('id', courseIds)
      .order('title')
    if (result.error) throw result.error
    return parseCourseOptions(result.data, false)
  }

  let query = client
    .from('courses')
    .select('id,title,teacher_id,category:course_categories(name),teacher:profiles!courses_teacher_id_fkey(full_name,unique_code)')
    .order('title')
  if (role === 'teacher') query = query.eq('teacher_id', userId)
  const result = await query
  if (result.error) throw result.error
  return parseCourseOptions(result.data, true)
}

const lectureSelectForManagement = `
  id,course_id,teacher_id,title,short_description,topic,lecture_date,
  duration_minutes,youtube_url,thumbnail_path,status,updated_at,
  course:courses!video_lectures_course_id_fkey(
    title,category:course_categories(name)
  ),
  teacher:profiles!video_lectures_teacher_id_fkey(full_name,unique_code)
`

const lectureSelectForStudent = `
  id,course_id,teacher_id,title,short_description,topic,lecture_date,
  duration_minutes,youtube_url,thumbnail_path,status,updated_at,
  course:courses!video_lectures_course_id_fkey(
    title,category:course_categories(name)
  )
`

function parseVideoLecture(row: Row): VideoLecture {
  if (
    typeof row.id !== 'string'
    || typeof row.course_id !== 'string'
    || typeof row.teacher_id !== 'string'
    || typeof row.title !== 'string'
    || typeof row.short_description !== 'string'
    || typeof row.lecture_date !== 'string'
    || typeof row.youtube_url !== 'string'
    || typeof row.updated_at !== 'string'
    || !isVideoLectureStatus(row.status)
    || (row.topic !== null && typeof row.topic !== 'string')
    || (row.duration_minutes !== null && typeof row.duration_minutes !== 'number')
    || (row.thumbnail_path !== null && typeof row.thumbnail_path !== 'string')
  ) {
    throw new Error('A video lecture record has invalid data.')
  }

  const course = relation(row.course)
  const category = relation(course?.category)
  const teacher = relation(row.teacher)
  const thumbnailPath = typeof row.thumbnail_path === 'string'
    ? row.thumbnail_path
    : null

  return {
    id: row.id,
    course_id: row.course_id,
    teacher_id: row.teacher_id,
    title: row.title,
    short_description: row.short_description,
    topic: typeof row.topic === 'string' ? row.topic : null,
    lecture_date: row.lecture_date,
    duration_minutes: typeof row.duration_minutes === 'number' ? row.duration_minutes : null,
    youtube_url: validateYouTubeUrl(row.youtube_url),
    thumbnail_path: thumbnailPath,
    thumbnail_url: thumbnailPath ? getVideoLectureCoverUrl(thumbnailPath) : null,
    status: row.status,
    updated_at: row.updated_at,
    course_title: typeof course?.title === 'string' ? course.title : null,
    category_name: typeof category?.name === 'string' ? category.name : null,
    teacher_name: typeof teacher?.full_name === 'string' ? teacher.full_name : null,
    teacher_unique_code: typeof teacher?.unique_code === 'string'
      ? teacher.unique_code
      : null,
  }
}

function parseLectures(value: unknown): VideoLecture[] {
  return rowsFrom(value).map(parseVideoLecture)
}

function orderLectures<T extends { order: (column: string, options?: { ascending?: boolean }) => T }>(
  query: T,
): T {
  return query.order('lecture_date', { ascending: false }).order('updated_at', { ascending: false })
}

export async function loadTeacherVideoLectures(
  teacherId: string,
  courseId = 'all',
  status: VideoLectureStatusFilter = 'all',
): Promise<VideoLecture[]> {
  const client = requireClient()
  let query = client
    .from('video_lectures')
    .select(lectureSelectForManagement)
    .eq('teacher_id', teacherId)
  if (courseId !== 'all') query = query.eq('course_id', courseId)
  if (status !== 'all') query = query.eq('status', status)
  const result = await orderLectures(query)
  if (result.error) throw result.error
  return parseLectures(result.data)
}

export async function loadStudentVideoLectures(
  studentId: string,
  courseId = 'all',
): Promise<VideoLecture[]> {
  const client = requireClient()
  const enrollmentResult = await client
    .from('enrollments')
    .select('course_id')
    .eq('student_id', studentId)
    .eq('status', 'approved')
  if (enrollmentResult.error) throw enrollmentResult.error
  const courseIds = rowsFrom(enrollmentResult.data).flatMap((row) =>
    typeof row.course_id === 'string' ? [row.course_id] : [],
  )
  if (!courseIds.length) return []

  let query = client
    .from('video_lectures')
    .select(lectureSelectForStudent)
    .eq('status', 'published')
    .in('course_id', courseIds)
  if (courseId !== 'all') query = query.eq('course_id', courseId)
  const result = await orderLectures(query)
  if (result.error) throw result.error
  return parseLectures(result.data)
}

export async function loadAdminVideoLectureCourses(): Promise<AdminVideoLectureCourse[]> {
  const client = requireClient()
  const [courseOptions, lectureResult] = await Promise.all([
    loadVideoLectureCourses('admin', ''),
    client.from('video_lectures').select('course_id,status,updated_at'),
  ])
  if (lectureResult.error) throw lectureResult.error

  const summaries = new Map<string, Omit<AdminVideoLectureCourse, keyof VideoLectureCourse>>()
  for (const row of rowsFrom(lectureResult.data)) {
    if (
      typeof row.course_id !== 'string'
      || !isVideoLectureStatus(row.status)
      || typeof row.updated_at !== 'string'
    ) {
      throw new Error('A video lecture summary record has invalid data.')
    }
    const summary = summaries.get(row.course_id) ?? {
      published_count: 0,
      draft_count: 0,
      archived_count: 0,
      last_updated_at: null,
    }
    if (row.status === 'published') summary.published_count += 1
    if (row.status === 'draft') summary.draft_count += 1
    if (row.status === 'archived') summary.archived_count += 1
    if (!summary.last_updated_at || row.updated_at > summary.last_updated_at) {
      summary.last_updated_at = row.updated_at
    }
    summaries.set(row.course_id, summary)
  }

  return courseOptions.map((course) => ({
    ...course,
    ...(summaries.get(course.id) ?? {
      published_count: 0,
      draft_count: 0,
      archived_count: 0,
      last_updated_at: null,
    }),
  }))
}

export async function loadAdminVideoLectures(
  courseId: string,
  status: VideoLectureStatusFilter = 'all',
): Promise<VideoLecture[]> {
  const client = requireClient()
  let query = client
    .from('video_lectures')
    .select(lectureSelectForManagement)
    .eq('course_id', courseId)
  if (status !== 'all') query = query.eq('status', status)
  const result = await orderLectures(query)
  if (result.error) throw result.error
  return parseLectures(result.data)
}

export async function saveVideoLecture(input: VideoLectureSaveInput): Promise<{
  id: string
  cleanupError: string | null
}> {
  const client = requireClient()
  const title = input.title.trim()
  const shortDescription = input.shortDescription.trim()
  const topic = input.topic?.trim() || null
  const youtubeUrl = validateYouTubeUrl(input.youtubeUrl)

  if (title.length < 5 || title.length > 140) {
    throw new Error('Lecture title must be between 5 and 140 characters.')
  }
  if (shortDescription.length > 500) {
    throw new Error('Short description must be 500 characters or fewer.')
  }
  if (topic && topic.length > 120) {
    throw new Error('Topic must be 120 characters or fewer.')
  }
  if (!input.courseId) throw new Error('Choose a course or batch.')
  if (!input.teacherId) throw new Error('Choose an assigned teacher.')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.lectureDate)) {
    throw new Error('Choose a valid lecture date.')
  }
  if (
    input.durationMinutes !== null
    && (!Number.isInteger(input.durationMinutes) || input.durationMinutes < 1 || input.durationMinutes > 1440)
  ) {
    throw new Error('Duration must be between 1 and 1,440 minutes.')
  }
  if (!isVideoLectureStatus(input.status)) {
    throw new Error('Choose a valid lecture status.')
  }
  if (input.actorRole === 'teacher' && input.teacherId !== input.actorId) {
    throw new Error('Teachers can manage only their own video lectures.')
  }
  if (input.actorRole === 'admin' && !input.id) {
    throw new Error('Only teachers can create video lectures.')
  }

  let uploadedPath: string | null = null
  if (input.coverFile) {
    const extension = validateVideoLectureCover(input.coverFile)
    uploadedPath = `${input.actorId}/${crypto.randomUUID()}.${extension}`
    const { error: uploadError } = await client.storage
      .from(VIDEO_LECTURE_COVER_BUCKET)
      .upload(uploadedPath, input.coverFile, {
        cacheControl: '3600',
        contentType: input.coverFile.type,
        upsert: false,
      })
    if (uploadError) {
      throw new Error(`Could not upload the cover image: ${uploadError.message}`)
    }
  }

  const thumbnailPath = uploadedPath
    ?? (input.clearCover ? null : input.previousCoverPath)
  const values = {
    course_id: input.courseId,
    teacher_id: input.teacherId,
    title,
    short_description: shortDescription,
    topic,
    lecture_date: input.lectureDate,
    duration_minutes: input.durationMinutes,
    youtube_url: youtubeUrl,
    thumbnail_path: thumbnailPath,
    status: input.status,
  }

  const saveResult = input.id
    ? await updateVideoLectureRow(input, values)
    : await client
        .from('video_lectures')
        .insert(values)
        .select('id')
        .maybeSingle()

  if (saveResult.error || !saveResult.data) {
    const saveMessage = saveResult.error?.message ?? 'the lecture record was not saved.'
    const cleanupError = uploadedPath ? await removeCoverFile(uploadedPath) : null
    const cleanupMessage = cleanupError
      ? ` The new cover could not be removed: ${cleanupError}`
      : ''
    throw new Error(`Could not save the video lecture: ${saveMessage}.${cleanupMessage}`)
  }

  let cleanupError: string | null = null
  if (
    input.previousCoverPath
    && input.previousCoverPath !== thumbnailPath
  ) {
    cleanupError = await removeCoverFile(input.previousCoverPath)
  }

  return { id: saveResult.data.id, cleanupError }
}

async function updateVideoLectureRow(
  input: VideoLectureSaveInput,
  values: {
    course_id: string
    teacher_id: string
    title: string
    short_description: string
    topic: string | null
    lecture_date: string
    duration_minutes: number | null
    youtube_url: string
    thumbnail_path: string | null
    status: VideoLectureStatus
  },
) {
  const client = requireClient()
  let query = client
    .from('video_lectures')
    .update(values)
    .eq('id', input.id ?? '')
  if (input.actorRole === 'teacher') query = query.eq('teacher_id', input.actorId)
  return query.select('id').maybeSingle()
}

export async function updateVideoLectureStatus(
  id: string,
  status: VideoLectureStatus,
  actorId: string,
  actorRole: 'admin' | 'teacher',
): Promise<void> {
  const client = requireClient()
  let query = client
    .from('video_lectures')
    .update({ status })
    .eq('id', id)
  if (actorRole === 'teacher') query = query.eq('teacher_id', actorId)
  const { data, error } = await query.select('id').maybeSingle()
  if (error) throw error
  if (!data) throw new Error('This video lecture is no longer available to update.')
}

async function removeCoverFile(path: string): Promise<string | null> {
  try {
    const { error } = await requireClient()
      .storage
      .from(VIDEO_LECTURE_COVER_BUCKET)
      .remove([path])
    return error?.message ?? null
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

export async function deleteVideoLecture(
  id: string,
  thumbnailPath: string | null,
  actorId: string,
  actorRole: 'admin' | 'teacher',
): Promise<string | null> {
  const client = requireClient()
  let query = client.from('video_lectures').delete().eq('id', id)
  if (actorRole === 'teacher') query = query.eq('teacher_id', actorId)
  const { data, error } = await query.select('id').maybeSingle()
  if (error) throw error
  if (!data) throw new Error('This video lecture is no longer available to delete.')
  return thumbnailPath ? removeCoverFile(thumbnailPath) : null
}
