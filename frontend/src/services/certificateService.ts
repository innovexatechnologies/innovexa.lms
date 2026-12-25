import { supabase, type PortalRole } from '../lib/supabase'

export type CertificateType = 'completion' | 'excellence' | 'participation'
export type CertificateStatus = 'pending_approval' | 'approved' | 'rejected' | 'revoked'

export interface CertificateRecord {
  id: string
  certificate_code: string | null
  student_id: string
  batch_id: string
  course_id: string
  certificate_type: CertificateType
  student_name_snapshot: string
  course_title_snapshot: string
  batch_name_snapshot: string
  final_percentage: number | null
  final_grade: string | null
  completion_date: string
  status: CertificateStatus
  rejection_reason: string | null
  approved_by: string | null
  approved_at: string | null
  revoked_by: string | null
  revoked_at: string | null
  revoke_reason: string | null
  storage_path: string | null
  verification_hash: string
  created_at: string
  updated_at: string
  student: { full_name: string; email: string; unique_code: string | null } | null
  batch: { title: string } | null
}

export interface CertificateVerification {
  verification_status: 'valid' | 'revoked' | 'not_found'
  certificate_code: string
  student_name_snapshot: string | null
  course_title_snapshot: string | null
  certificate_type: CertificateType | null
  approved_at: string | null
  revoked_at: string | null
}

export interface CertificateBatch {
  id: string
  title: string
}

export interface CertificateEligibleStudent {
  id: string
  full_name: string
  unique_code: string | null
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

function parseCertificate(row: Row): CertificateRecord | null {
  if (
    typeof row.id !== 'string'
    || (row.certificate_code !== null && typeof row.certificate_code !== 'string')
    || typeof row.student_id !== 'string'
    || typeof row.batch_id !== 'string'
    || typeof row.course_id !== 'string'
    || !isCertificateType(row.certificate_type)
    || typeof row.student_name_snapshot !== 'string'
    || typeof row.course_title_snapshot !== 'string'
    || typeof row.batch_name_snapshot !== 'string'
    || typeof row.completion_date !== 'string'
    || !isCertificateStatus(row.status)
    || typeof row.verification_hash !== 'string'
    || typeof row.created_at !== 'string'
    || typeof row.updated_at !== 'string'
  ) return null

  let student: CertificateRecord['student'] = null
  if (
    isRow(row.student)
    && typeof row.student.full_name === 'string'
    && typeof row.student.email === 'string'
    && (typeof row.student.unique_code === 'string' || row.student.unique_code === null)
  ) {
    student = {
      full_name: row.student.full_name,
      email: row.student.email,
      unique_code: row.student.unique_code,
    }
  }

  let batch: CertificateRecord['batch'] = null
  if (isRow(row.batch) && typeof row.batch.title === 'string') {
    batch = { title: row.batch.title }
  }

  return {
    id: row.id,
    certificate_code: row.certificate_code,
    student_id: row.student_id,
    batch_id: row.batch_id,
    course_id: row.course_id,
    certificate_type: row.certificate_type,
    student_name_snapshot: row.student_name_snapshot,
    course_title_snapshot: row.course_title_snapshot,
    batch_name_snapshot: row.batch_name_snapshot,
    final_percentage: typeof row.final_percentage === 'number' ? row.final_percentage : null,
    final_grade: typeof row.final_grade === 'string' ? row.final_grade : null,
    completion_date: row.completion_date,
    status: row.status,
    rejection_reason: typeof row.rejection_reason === 'string' ? row.rejection_reason : null,
    approved_by: typeof row.approved_by === 'string' ? row.approved_by : null,
    approved_at: typeof row.approved_at === 'string' ? row.approved_at : null,
    revoked_by: typeof row.revoked_by === 'string' ? row.revoked_by : null,
    revoked_at: typeof row.revoked_at === 'string' ? row.revoked_at : null,
    revoke_reason: typeof row.revoke_reason === 'string' ? row.revoke_reason : null,
    storage_path: typeof row.storage_path === 'string' ? row.storage_path : null,
    verification_hash: row.verification_hash,
    created_at: row.created_at,
    updated_at: row.updated_at,
    student,
    batch,
  }
}

function isCertificateType(value: unknown): value is CertificateType {
  return value === 'completion' || value === 'excellence' || value === 'participation'
}

function isCertificateStatus(value: unknown): value is CertificateStatus {
  return value === 'pending_approval'
    || value === 'approved'
    || value === 'rejected'
    || value === 'revoked'
}

export async function loadCertificates(role: PortalRole, userId: string) {
  const client = requireClient()
  let query = client
    .from('certificates')
    .select(`
      id,certificate_code,student_id,batch_id,course_id,certificate_type,
      student_name_snapshot,course_title_snapshot,batch_name_snapshot,
      final_percentage,final_grade,completion_date,status,rejection_reason,
      approved_by,approved_at,revoked_by,revoked_at,revoke_reason,
      storage_path,verification_hash,created_at,updated_at,
      student:profiles!certificates_student_id_fkey(full_name,email,unique_code),
      batch:courses(title)
    `)
    .order('created_at', { ascending: false })

  if (role === 'student') {
    query = query.eq('student_id', userId).in('status', ['approved', 'revoked'])
  }
  const result = await query
  if (result.error) throw result.error
  return rowsFrom(result.data).flatMap((row) => {
    const certificate = parseCertificate(row)
    return certificate ? [certificate] : []
  })
}

export async function loadCertificateBatches(
  role: PortalRole,
  userId: string,
): Promise<CertificateBatch[]> {
  const client = requireClient()
  let query = client.from('courses').select('id,title').order('title')
  if (role === 'teacher') query = query.eq('teacher_id', userId)
  const result = await query
  if (result.error) throw result.error
  return rowsFrom(result.data).flatMap((row) =>
    typeof row.id === 'string' && typeof row.title === 'string'
      ? [{ id: row.id, title: row.title }]
      : [],
  )
}

export async function loadCertificateEligibleStudents(
  batchId: string,
): Promise<CertificateEligibleStudent[]> {
  const client = requireClient()
  const result = await client
    .from('enrollments')
    .select('student:profiles!enrollments_student_id_fkey(id,full_name,unique_code)')
    .eq('course_id', batchId)
    .eq('status', 'approved')
  if (result.error) throw result.error
  return rowsFrom(result.data).flatMap((row) => {
    if (
      !isRow(row.student)
      || typeof row.student.id !== 'string'
      || typeof row.student.full_name !== 'string'
      || (
        typeof row.student.unique_code !== 'string'
        && row.student.unique_code !== null
      )
    ) return []
    return [{
      id: row.student.id,
      full_name: row.student.full_name,
      unique_code: row.student.unique_code,
    }]
  })
}

export async function requestCertificate(input: {
  studentId: string
  batchId: string
  certificateType: CertificateType
}) {
  const client = requireClient()
  const result = await client.rpc('create_certificate_request', {
    p_student_id: input.studentId,
    p_batch_id: input.batchId,
    p_certificate_type: input.certificateType,
  })
  if (result.error) throw result.error
  return result.data as string
}

export async function approveCertificate(certificateId: string) {
  const client = requireClient()
  const result = await client.functions.invoke('admin-approve-certificate', {
    body: { certificateId },
  })
  if (result.error) throw result.error
  return result.data as { certificateCode: string; storagePath: string }
}

export async function rejectCertificate(certificateId: string, reason: string) {
  const client = requireClient()
  const { data: authData, error: authError } = await client.auth.getUser()
  if (authError || !authData.user) {
    throw new Error('Your signed-in administrator session is unavailable.')
  }
  const result = await client.rpc('reject_certificate', {
    p_certificate_id: certificateId,
    p_admin_id: authData.user.id,
    p_reason: reason,
  })
  if (result.error) throw result.error
}

export async function revokeCertificate(certificateId: string, reason: string) {
  const client = requireClient()
  const { data: authData, error: authError } = await client.auth.getUser()
  if (authError || !authData.user) {
    throw new Error('Your signed-in administrator session is unavailable.')
  }
  const result = await client.rpc('revoke_certificate', {
    p_certificate_id: certificateId,
    p_admin_id: authData.user.id,
    p_reason: reason,
  })
  if (result.error) throw result.error
}

export async function createCertificateSignedUrl(storagePath: string) {
  const client = requireClient()
  const result = await client.storage
    .from('certificates')
    .createSignedUrl(storagePath, 60)
  if (result.error) throw result.error
  return result.data.signedUrl
}

export async function verifyCertificateCode(
  certificateCode: string,
): Promise<CertificateVerification> {
  const client = requireClient()
  const result = await client.rpc('verify_certificate_code', {
    p_certificate_code: certificateCode,
  })
  if (result.error) throw result.error
  const row = Array.isArray(result.data) ? result.data[0] : null
  if (!isRow(row)) {
    return {
      verification_status: 'not_found',
      certificate_code: certificateCode,
      student_name_snapshot: null,
      course_title_snapshot: null,
      certificate_type: null,
      approved_at: null,
      revoked_at: null,
    }
  }
  return {
    verification_status:
      row.verification_status === 'valid'
      || row.verification_status === 'revoked'
        ? row.verification_status
        : 'not_found',
    certificate_code: typeof row.certificate_code === 'string'
      ? row.certificate_code
      : certificateCode,
    student_name_snapshot:
      typeof row.student_name_snapshot === 'string' ? row.student_name_snapshot : null,
    course_title_snapshot:
      typeof row.course_title_snapshot === 'string' ? row.course_title_snapshot : null,
    certificate_type:
      isCertificateType(row.certificate_type) ? row.certificate_type : null,
    approved_at: typeof row.approved_at === 'string' ? row.approved_at : null,
    revoked_at: typeof row.revoked_at === 'string' ? row.revoked_at : null,
  }
}
