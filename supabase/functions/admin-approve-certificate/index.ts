import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { jsPDF } from 'https://esm.sh/jspdf@4.2.1'
import * as QRCode from 'https://esm.sh/qrcode@1.5.4'

const corsHeaders = {
  'Access-Control-Allow-Origin': Deno.env.get('FRONTEND_ORIGIN') ?? 'http://localhost:5173',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  Vary: 'Origin',
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }
  if (request.method !== 'POST') {
    return json({ error: 'Method not allowed.' }, 405)
  }

  const authorization = request.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) {
    return json({ error: 'A signed-in administrator is required.' }, 401)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return json({ error: 'Certificate approval is not configured.' }, 503)
  }

  const callerClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: authorization } },
  })
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const { data: authData, error: authError } = await callerClient.auth.getUser(
    authorization.slice('Bearer '.length),
  )
  if (authError || !authData.user) {
    return json({ error: 'Your session is invalid. Sign in again.' }, 401)
  }

  const { data: adminProfile, error: profileError } = await adminClient
    .from('profiles')
    .select('role, approval_status')
    .eq('id', authData.user.id)
    .maybeSingle()
  if (profileError) {
    console.error('Admin profile lookup failed:', profileError.message)
    return json({ error: 'Could not verify administrator access.' }, 500)
  }
  if (adminProfile?.role !== 'admin' || adminProfile.approval_status !== 'approved') {
    return json({ error: 'Only an approved administrator can approve certificates.' }, 403)
  }

  let input: unknown
  try {
    input = await request.json()
  } catch {
    return json({ error: 'Request body must be valid JSON.' }, 400)
  }
  if (typeof input !== 'object' || input === null) {
    return json({ error: 'Provide a certificate ID.' }, 400)
  }
  const certificateId = (input as Record<string, unknown>).certificateId
  if (
    typeof certificateId !== 'string'
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(certificateId)
  ) {
    return json({ error: 'Provide a valid certificate ID.' }, 400)
  }

  const approval = await adminClient.rpc('approve_certificate', {
    p_certificate_id: certificateId,
    p_admin_id: authData.user.id,
  })
  if (approval.error) {
    console.error('Certificate approval failed:', approval.error.message)
    return json({ error: approval.error.message }, 400)
  }
  const certificateCode = approval.data
  if (typeof certificateCode !== 'string') {
    return json({ error: 'Certificate approval did not return a code.' }, 500)
  }

  const certificateResult = await adminClient
    .from('certificates')
    .select(`
      batch_id,student_id,certificate_code,certificate_type,
      student_name_snapshot,father_name_snapshot,course_title_snapshot,batch_name_snapshot,
      final_percentage,final_grade,completion_date,issued_at,storage_path
    `)
    .eq('id', certificateId)
    .maybeSingle()
  if (certificateResult.error || !certificateResult.data) {
    return json({ error: 'Approved certificate data could not be loaded.' }, 500)
  }
  const certificate = certificateResult.data
  const storagePath = typeof certificate.storage_path === 'string'
    ? certificate.storage_path
    : `${certificate.batch_id}/${certificate.student_id}/${certificateCode}.pdf`

  const frontendOrigin = Deno.env.get('FRONTEND_ORIGIN') ?? 'http://localhost:5173'
  const verificationUrl = `${frontendOrigin}/verify/${encodeURIComponent(certificateCode)}`
  const qrDataUrl = await QRCode.toDataURL(verificationUrl, {
    errorCorrectionLevel: 'M',
    margin: 1,
    width: 256,
    color: { dark: '#102943', light: '#ffffff' },
  })

  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  pdf.setFillColor(246, 250, 251)
  pdf.rect(0, 0, 297, 210, 'F')
  pdf.setDrawColor(10, 35, 58)
  pdf.setLineWidth(1.2)
  pdf.rect(9, 9, 279, 192)
  pdf.setDrawColor(19, 145, 139)
  pdf.setLineWidth(0.55)
  pdf.rect(13, 13, 271, 184)
  pdf.setTextColor(232, 237, 239)
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(42)
  pdf.text('INNOVEXA.LMS', 148.5, 116, {
    align: 'center',
    angle: 0,
  })
  pdf.setTextColor(10, 35, 58)
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(15)
  pdf.text('INNOVEXA TECHNOLOGIES', 148.5, 31, { align: 'center' })
  pdf.setFont('helvetica', 'normal')
  pdf.setTextColor(78, 104, 123)
  pdf.setFontSize(8)
  pdf.text('LEARN  ·  GROW  ·  INNOVATE', 148.5, 39, { align: 'center' })
  pdf.setTextColor(10, 35, 58)
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(24)
  const certificateTitle = certificate.certificate_type === 'excellence'
    ? 'CERTIFICATE OF EXCELLENCE'
    : certificate.certificate_type === 'participation'
      ? 'CERTIFICATE OF PARTICIPATION'
      : 'CERTIFICATE OF COMPLETION'
  pdf.text(certificateTitle, 148.5, 66, { align: 'center' })
  pdf.setFont('helvetica', 'normal')
  pdf.setTextColor(78, 104, 123)
  pdf.setFontSize(12)
  pdf.text('This certificate is proudly presented to', 148.5, 86, { align: 'center' })
  pdf.setTextColor(10, 35, 58)
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(25)
  pdf.text(certificate.student_name_snapshot, 148.5, 103, { align: 'center' })
  pdf.setFont('helvetica', 'normal')
  pdf.setTextColor(78, 104, 123)
  pdf.setFontSize(9)
  pdf.text(
    certificate.father_name_snapshot
      ? `Son/Daughter of ${certificate.father_name_snapshot}`
      : 'Father / guardian name unavailable',
    148.5,
    111,
    { align: 'center' },
  )
  pdf.setFont('helvetica', 'normal')
  pdf.setTextColor(78, 104, 123)
  pdf.setFontSize(11)
  pdf.text('has successfully completed', 148.5, 123, { align: 'center' })
  pdf.setFont('helvetica', 'bold')
  pdf.setTextColor(19, 120, 116)
  pdf.setFontSize(18)
  pdf.text(certificate.course_title_snapshot, 148.5, 137, { align: 'center' })
  pdf.setFont('helvetica', 'normal')
  pdf.setTextColor(78, 104, 123)
  pdf.setFontSize(10)
  pdf.text(`Batch: ${certificate.batch_name_snapshot}`, 148.5, 147, { align: 'center' })
  pdf.text(`Completed on ${certificate.completion_date}`, 148.5, 155, { align: 'center' })
  if (certificate.final_percentage !== null) {
    pdf.text(
      `Final result: ${certificate.final_percentage}%${certificate.final_grade ? ` · ${certificate.final_grade}` : ''}`,
      148.5,
      163,
      { align: 'center' },
    )
  }
  pdf.setDrawColor(126, 151, 164)
  pdf.setLineWidth(0.35)
  pdf.line(30, 177, 83, 177)
  pdf.line(214, 177, 267, 177)
  pdf.setFont('helvetica', 'normal')
  pdf.setTextColor(78, 104, 123)
  pdf.setFontSize(8)
  pdf.text('INSTRUCTOR', 56.5, 183, { align: 'center' })
  pdf.text('DIRECTOR / ADMINISTRATOR', 240.5, 183, { align: 'center' })
  pdf.addImage(qrDataUrl, 'PNG', 241, 145, 27, 27)
  pdf.setFontSize(7)
  pdf.text('SCAN TO VERIFY', 254.5, 184, { align: 'center' })
  pdf.setFontSize(8)
  pdf.text(`CERTIFICATE ID  ${certificateCode}`, 148.5, 190, { align: 'center' })
  pdf.setFontSize(7)
  pdf.text(`VERIFY  ${verificationUrl}`, 148.5, 196, { align: 'center' })
  pdf.text(
    `ISSUE DATE  ${certificate.issued_at
      ? new Date(certificate.issued_at).toISOString().slice(0, 10)
      : certificate.completion_date}`,
    148.5,
    201,
    { align: 'center' },
  )

  const pdfBuffer = pdf.output('arraybuffer')
  const upload = await adminClient.storage
    .from('certificates')
    .upload(storagePath, pdfBuffer, {
      contentType: 'application/pdf',
      upsert: true,
    })
  if (upload.error) {
    console.error('Certificate PDF upload failed:', upload.error.message)
    return json({ error: 'Certificate was approved but its PDF upload failed. Retry approval.' }, 500)
  }

  const mark = await adminClient.rpc('mark_certificate_storage_path', {
    p_certificate_id: certificateId,
    p_admin_id: authData.user.id,
    p_storage_path: storagePath,
  })
  if (mark.error) {
    console.error('Certificate storage path update failed:', mark.error.message)
    return json({ error: 'PDF was uploaded but certificate storage metadata failed.' }, 500)
  }

  return json({ certificateCode, storagePath })
})

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}
