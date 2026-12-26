import { supabase, type PortalRole } from '../lib/supabase'
import logoUrl from '../../../assets/logo.jpg'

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
  father_name_snapshot: string | null
  course_title_snapshot: string
  batch_name_snapshot: string
  final_percentage: number | null
  final_grade: string | null
  completion_date: string
  status: CertificateStatus
  rejection_reason: string | null
  approved_by: string | null
  approved_at: string | null
  issued_at: string | null
  issued_by_override: boolean
  override_reason: string | null
  issued_by_admin_id: string | null
  reissue_of: string | null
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
  verification_status: 'active' | 'revoked' | 'not_found'
  certificate_code: string
  student_name_snapshot: string | null
  course_title_snapshot: string | null
  batch_name_snapshot: string | null
  certificate_type: CertificateType | null
  approved_at: string | null
  issued_at: string | null
  revoked_at: string | null
  revoke_reason: string | null
}

export interface CertificateBatch {
  id: string
  title: string
}

export interface CertificateEligibleStudent {
  id: string
  full_name: string
  father_name: string | null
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
    || (row.father_name_snapshot !== null && typeof row.father_name_snapshot !== 'string')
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
    father_name_snapshot:
      typeof row.father_name_snapshot === 'string' ? row.father_name_snapshot : null,
    course_title_snapshot: row.course_title_snapshot,
    batch_name_snapshot: row.batch_name_snapshot,
    final_percentage: typeof row.final_percentage === 'number' ? row.final_percentage : null,
    final_grade: typeof row.final_grade === 'string' ? row.final_grade : null,
    completion_date: row.completion_date,
    status: row.status,
    rejection_reason: typeof row.rejection_reason === 'string' ? row.rejection_reason : null,
    approved_by: typeof row.approved_by === 'string' ? row.approved_by : null,
    approved_at: typeof row.approved_at === 'string' ? row.approved_at : null,
    issued_at: typeof row.issued_at === 'string' ? row.issued_at : null,
    issued_by_override: row.issued_by_override === true,
    override_reason: typeof row.override_reason === 'string' ? row.override_reason : null,
    issued_by_admin_id:
      typeof row.issued_by_admin_id === 'string' ? row.issued_by_admin_id : null,
    reissue_of: typeof row.reissue_of === 'string' ? row.reissue_of : null,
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
      student_name_snapshot,father_name_snapshot,course_title_snapshot,batch_name_snapshot,
      final_percentage,final_grade,completion_date,status,rejection_reason,
      approved_by,approved_at,issued_at,issued_by_override,override_reason,
      issued_by_admin_id,reissue_of,revoked_by,revoked_at,revoke_reason,
      storage_path,verification_hash,created_at,updated_at,
      student:profiles!certificates_student_id_fkey(full_name,email,unique_code),
      batch:courses(title)
    `)
    .order('created_at', { ascending: false })

  if (role === 'student') {
    query = query
      .eq('student_id', userId)
      .in('status', ['pending_approval', 'approved', 'revoked'])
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
    .select('student:profiles!enrollments_student_id_fkey(id,full_name,father_name,unique_code)')
    .eq('course_id', batchId)
    .eq('status', 'approved')
  if (result.error) throw result.error
  return rowsFrom(result.data).flatMap((row) => {
    if (
      !isRow(row.student)
      || typeof row.student.id !== 'string'
      || typeof row.student.full_name !== 'string'
      || (row.student.father_name !== null && typeof row.student.father_name !== 'string')
      || (
        typeof row.student.unique_code !== 'string'
        && row.student.unique_code !== null
      )
    ) return []
    return [{
      id: row.student.id,
      full_name: row.student.full_name,
      father_name: row.student.father_name,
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

export async function issueCertificateOverride(input: {
  studentId: string
  batchId: string
  certificateType: CertificateType
  overrideReason: string
}) {
  const client = requireClient()
  const { data: authData, error: authError } = await client.auth.getUser()
  if (authError || !authData.user) {
    throw new Error('Your signed-in administrator session is unavailable.')
  }
  const result = await client.rpc('admin_issue_certificate_override', {
    p_student_id: input.studentId,
    p_batch_id: input.batchId,
    p_certificate_type: input.certificateType,
    p_override_reason: input.overrideReason,
    p_admin_id: authData.user.id,
  })
  if (result.error) throw result.error
  return result.data as string
}

export async function bulkIssueCertificateOverrides(input: {
  batchId: string
  certificateType: CertificateType
  overrideReason: string
  studentIds: string[]
}) {
  const results = await Promise.allSettled(
    input.studentIds.map((studentId) =>
      issueCertificateOverride({
        studentId,
        batchId: input.batchId,
        certificateType: input.certificateType,
        overrideReason: input.overrideReason,
      }),
    ),
  )
  const failed = results.filter(
    (result): result is PromiseRejectedResult => result.status === 'rejected',
  )
  if (failed.length) {
    throw new Error(
      `${failed.length} of ${results.length} certificate overrides could not be issued.`,
    )
  }
  return results.length
}

export async function reissueCertificate(certificateId: string, reason: string) {
  const client = requireClient()
  const { data: authData, error: authError } = await client.auth.getUser()
  if (authError || !authData.user) {
    throw new Error('Your signed-in administrator session is unavailable.')
  }
  const result = await client.rpc('reissue_certificate', {
    p_certificate_id: certificateId,
    p_admin_id: authData.user.id,
    p_reason: reason,
  })
  if (result.error) throw result.error
  return result.data as string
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

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Certificate logo could not be loaded.'))
    image.src = url
  })
}

function formatPngDate(value: string | null): string {
  if (!value) return 'Issue date unavailable'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(date)
}

export async function downloadCertificatePng(record: CertificateRecord): Promise<void> {
  if (!record.certificate_code || record.status !== 'approved') {
    throw new Error('Only approved certificates can be exported.')
  }
  const [{ toDataURL }, logo] = await Promise.all([
    import('qrcode'),
    loadImage(logoUrl),
  ])
  const verificationUrl = `${window.location.origin}/verify/${encodeURIComponent(record.certificate_code)}`
  const qrDataUrl = await toDataURL(verificationUrl, {
    errorCorrectionLevel: 'M',
    margin: 1,
    width: 512,
    color: { dark: '#102943', light: '#ffffff' },
  })

  const canvas = document.createElement('canvas')
  canvas.width = 3508
  canvas.height = 2480
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Your browser cannot generate a PNG certificate.')

  context.fillStyle = '#f8fafb'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.strokeStyle = '#102943'
  context.lineWidth = 16
  context.strokeRect(110, 110, 3288, 2260)
  context.strokeStyle = '#13918b'
  context.lineWidth = 7
  context.strokeRect(160, 160, 3188, 2160)

  context.globalAlpha = 0.035
  context.drawImage(logo, 1380, 815, 748, 748)
  context.globalAlpha = 1
  context.drawImage(logo, 280, 245, 250, 250)

  context.fillStyle = '#102943'
  context.textAlign = 'center'
  context.font = '700 88px Arial'
  context.fillText('INNOVEXA LEARNING HUB', 1754, 350)
  context.fillStyle = '#4f687b'
  context.font = '400 42px Arial'
  context.fillText('INNOVEXA.LMS  ·  LEARN  ·  GROW  ·  INNOVATE', 1754, 430)
  context.fillStyle = '#102943'
  context.font = '700 132px Arial'
  context.fillText('CERTIFICATE OF COMPLETION', 1754, 760)

  context.fillStyle = '#4f687b'
  context.font = '400 60px Arial'
  context.fillText('This is to certify that', 1754, 1000)
  context.fillStyle = '#102943'
  context.font = '700 116px Georgia'
  context.fillText(record.student_name_snapshot, 1754, 1170)
  context.fillStyle = '#4f687b'
  context.font = '400 52px Arial'
  context.fillText(
    record.father_name_snapshot
      ? `Son/Daughter of ${record.father_name_snapshot}`
      : 'Father/Guardian name unavailable',
    1754,
    1260,
  )
  context.fillText('has successfully completed', 1754, 1400)
  context.fillStyle = '#138f88'
  context.font = '700 92px Arial'
  context.fillText(record.course_title_snapshot, 1754, 1540)
  context.fillStyle = '#4f687b'
  context.font = '400 46px Arial'
  context.fillText(record.batch_name_snapshot, 1754, 1625)

  context.textAlign = 'left'
  context.fillStyle = '#102943'
  context.font = '700 42px Arial'
  context.fillText('INSTRUCTOR / COORDINATOR', 340, 2180)
  context.fillText('AUTHORIZED SIGNATORY', 2420, 2180)
  context.strokeStyle = '#7e97a4'
  context.lineWidth = 5
  context.beginPath()
  context.moveTo(340, 2100)
  context.lineTo(1120, 2100)
  context.moveTo(2420, 2100)
  context.lineTo(3200, 2100)
  context.stroke()

  const qrImage = await loadImage(qrDataUrl)
  context.drawImage(qrImage, 3030, 1820, 260, 260)
  context.fillStyle = '#4f687b'
  context.font = '400 34px Arial'
  context.textAlign = 'center'
  context.fillText(`CERTIFICATE ID  ${record.certificate_code}`, 1754, 2290)
  context.fillText(`ISSUE DATE  ${formatPngDate(record.issued_at)}`, 1754, 2345)

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((value) => {
      if (value) resolve(value)
      else reject(new Error('Could not create the PNG certificate.'))
    }, 'image/png')
  })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${record.certificate_code}.png`
  link.click()
  URL.revokeObjectURL(url)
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
      batch_name_snapshot: null,
      certificate_type: null,
      approved_at: null,
      issued_at: null,
      revoked_at: null,
      revoke_reason: null,
    }
  }
  return {
    verification_status:
      row.verification_status === 'active'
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
    batch_name_snapshot:
      typeof row.batch_name_snapshot === 'string' ? row.batch_name_snapshot : null,
    certificate_type:
      isCertificateType(row.certificate_type) ? row.certificate_type : null,
    approved_at: typeof row.approved_at === 'string' ? row.approved_at : null,
    issued_at: typeof row.issued_at === 'string' ? row.issued_at : null,
    revoked_at: typeof row.revoked_at === 'string' ? row.revoked_at : null,
    revoke_reason: typeof row.revoke_reason === 'string' ? row.revoke_reason : null,
  }
}
