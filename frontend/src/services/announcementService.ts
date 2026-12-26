import { supabase, type PortalRole } from '../lib/supabase'

export type AnnouncementAuthorRole = 'admin' | 'teacher'
export type AnnouncementScope = 'global' | 'students_only' | 'teachers_only' | 'batch'
export type AnnouncementCategory = 'holiday' | 'urgent' | 'general' | 'class_update' | 'exam'
export type AnnouncementStatus = 'published' | 'hidden' | 'archived'

export interface AnnouncementBatch {
  id: string
  title: string
  category: string
}

export interface AnnouncementRecord {
  id: string
  author_id: string
  author_role: AnnouncementAuthorRole
  scope: AnnouncementScope
  batch_id: string | null
  category: AnnouncementCategory
  title: string
  body: string
  is_pinned: boolean
  status: AnnouncementStatus
  expires_at: string | null
  created_at: string
  updated_at: string
  author: { full_name: string; role: PortalRole } | null
  batch: { title: string } | null
}

export interface AnnouncementInput {
  authorId: string
  authorRole: AnnouncementAuthorRole
  scope: AnnouncementScope
  batchId: string | null
  category: AnnouncementCategory
  title: string
  body: string
  isPinned: boolean
  expiresAt: string | null
  status?: AnnouncementStatus
}

export interface AnnouncementUpdateInput {
  scope?: AnnouncementScope
  batchId?: string | null
  category?: AnnouncementCategory
  title?: string
  body?: string
  isPinned?: boolean
  expiresAt?: string | null
  status?: AnnouncementStatus
}

type Row = Record<string, unknown>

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

function isAuthorRole(value: unknown): value is AnnouncementAuthorRole {
  return value === 'admin' || value === 'teacher'
}

function isScope(value: unknown): value is AnnouncementScope {
  return value === 'global'
    || value === 'students_only'
    || value === 'teachers_only'
    || value === 'batch'
}

function isCategory(value: unknown): value is AnnouncementCategory {
  return value === 'holiday'
    || value === 'urgent'
    || value === 'general'
    || value === 'class_update'
    || value === 'exam'
}

function isStatus(value: unknown): value is AnnouncementStatus {
  return value === 'published' || value === 'hidden' || value === 'archived'
}

function parseAnnouncement(row: Row): AnnouncementRecord | null {
  if (
    typeof row.id !== 'string'
    || typeof row.author_id !== 'string'
    || !isAuthorRole(row.author_role)
    || !isScope(row.scope)
    || (row.batch_id !== null && typeof row.batch_id !== 'string')
    || !isCategory(row.category)
    || typeof row.title !== 'string'
    || typeof row.body !== 'string'
    || typeof row.is_pinned !== 'boolean'
    || !isStatus(row.status)
    || (row.expires_at !== null && typeof row.expires_at !== 'string')
    || typeof row.created_at !== 'string'
    || typeof row.updated_at !== 'string'
  ) return null

  let author: AnnouncementRecord['author'] = null
  if (
    isRow(row.author)
    && typeof row.author.full_name === 'string'
    && (row.author.role === 'admin' || row.author.role === 'teacher')
  ) {
    author = { full_name: row.author.full_name, role: row.author.role }
  }

  let batch: AnnouncementRecord['batch'] = null
  if (isRow(row.batch) && typeof row.batch.title === 'string') {
    batch = { title: row.batch.title }
  }

  return {
    id: row.id,
    author_id: row.author_id,
    author_role: row.author_role,
    scope: row.scope,
    batch_id: row.batch_id,
    category: row.category,
    title: row.title,
    body: row.body,
    is_pinned: row.is_pinned,
    status: row.status,
    expires_at: row.expires_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
    author,
    batch,
  }
}

export async function loadAnnouncementBatches(
  role: PortalRole,
  userId: string,
): Promise<AnnouncementBatch[]> {
  const client = requireClient()
  let query = client
    .from('courses')
    .select('id,title,category:course_categories(name)')
    .order('title')
  if (role === 'teacher') query = query.eq('teacher_id', userId)
  if (role === 'student') query = query.in('id', [])
  const result = await query
  if (result.error) throw result.error
  return rowsFrom(result.data).flatMap((row) => {
    if (typeof row.id !== 'string' || typeof row.title !== 'string') return []
    const category = isRow(row.category) && typeof row.category.name === 'string'
      ? row.category.name
      : 'Course'
    return [{ id: row.id, title: row.title, category }]
  })
}

export async function loadAnnouncements(input: {
  role: PortalRole
  userId: string
  view: 'feed' | 'my-batch' | 'admin-notices' | 'all'
  status?: AnnouncementStatus | 'all'
  category?: AnnouncementCategory | 'all'
}): Promise<AnnouncementRecord[]> {
  const client = requireClient()
  let query = client
    .from('announcements')
    .select(`
      id,author_id,author_role,scope,batch_id,category,title,body,
      is_pinned,status,expires_at,created_at,updated_at,
      author:profiles!announcements_author_id_fkey(full_name,role),
      batch:courses!announcements_batch_id_fkey(title)
    `)
    .order('is_pinned', { ascending: false })
    .order('created_at', { ascending: false })

  if (input.role === 'student') {
    query = query.eq('status', 'published')
  } else if (input.view === 'feed') {
    query = query.eq('status', 'published')
  } else if (input.view === 'my-batch') {
    query = query.eq('author_id', input.userId)
      .eq('author_role', 'teacher')
  } else if (input.view === 'admin-notices') {
    query = query.eq('author_role', 'admin')
      .eq('status', 'published')
  }

  if (input.status && input.status !== 'all') query = query.eq('status', input.status)
  if (input.category && input.category !== 'all') query = query.eq('category', input.category)

  const result = await query
  if (result.error) throw result.error
  return rowsFrom(result.data).flatMap((row) => {
    const announcement = parseAnnouncement(row)
    return announcement ? [announcement] : []
  })
}

export async function createAnnouncement(input: AnnouncementInput) {
  const client = requireClient()
  const result = await client
    .from('announcements')
    .insert({
      author_id: input.authorId,
      author_role: input.authorRole,
      scope: input.scope,
      batch_id: input.batchId,
      category: input.category,
      title: input.title.trim(),
      body: input.body.trim(),
      is_pinned: input.isPinned,
      status: input.status ?? 'published',
      expires_at: input.expiresAt,
      published_at: input.status === 'published' || input.status === undefined
        ? new Date().toISOString()
        : null,
      created_by: input.authorId,
      course_id: input.batchId,
    })
    .select('id')
    .single()
  if (result.error) throw result.error
  return result.data.id as string
}

export async function updateAnnouncement(
  announcementId: string,
  input: AnnouncementUpdateInput,
) {
  const client = requireClient()
  const patch: Row = {}
  if (input.scope !== undefined) patch.scope = input.scope
  if (input.batchId !== undefined) {
    patch.batch_id = input.batchId
    patch.course_id = input.batchId
  }
  if (input.category !== undefined) patch.category = input.category
  if (input.title !== undefined) patch.title = input.title.trim()
  if (input.body !== undefined) patch.body = input.body.trim()
  if (input.isPinned !== undefined) patch.is_pinned = input.isPinned
  if (input.expiresAt !== undefined) patch.expires_at = input.expiresAt
  if (input.status !== undefined) {
    patch.status = input.status
    patch.published_at = input.status === 'published' ? new Date().toISOString() : null
  }
  const result = await client
    .from('announcements')
    .update(patch)
    .eq('id', announcementId)
  if (result.error) throw result.error
}

export async function deleteAnnouncement(announcementId: string) {
  const client = requireClient()
  const result = await client
    .from('announcements')
    .delete()
    .eq('id', announcementId)
  if (result.error) throw result.error
}

export async function markAnnouncementsRead(
  userId: string,
  announcementIds: string[],
) {
  if (!announcementIds.length) return
  const client = requireClient()
  const result = await client
    .from('announcement_reads')
    .upsert(
      announcementIds.map((announcementId) => ({
        announcement_id: announcementId,
        user_id: userId,
        read_at: new Date().toISOString(),
      })),
      { onConflict: 'announcement_id,user_id' },
    )
  if (result.error) throw result.error
}

export async function loadUnreadAnnouncementCount(
  userId: string,
): Promise<number> {
  const client = requireClient()
  const visible = await client
    .from('announcements')
    .select('id')
    .eq('status', 'published')
  if (visible.error) throw visible.error
  const visibleIds = rowsFrom(visible.data).flatMap((row) =>
    typeof row.id === 'string' ? [row.id] : [],
  )
  if (!visibleIds.length) return 0

  const reads = await client
    .from('announcement_reads')
    .select('announcement_id')
    .eq('user_id', userId)
    .in('announcement_id', visibleIds)
  if (reads.error) throw reads.error
  const readIds = new Set(rowsFrom(reads.data).flatMap((row) =>
    typeof row.announcement_id === 'string' ? [row.announcement_id] : [],
  ))
  return visibleIds.filter((id) => !readIds.has(id)).length
}
