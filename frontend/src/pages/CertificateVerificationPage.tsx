import { useEffect, useState } from 'react'
import { ArrowLeft, BadgeCheck, ShieldAlert } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'

interface VerifiedCertificate {
  is_valid: boolean
  certificate_id: string
  student_name: string
  student_code: string | null
  course_title: string
  completion_date: string
  institute_name: string
  status: 'active' | 'revoked'
}

function formatCompletionDate(value: string) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T12:00:00`)
    : new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(date)
}

function CertificateVerificationPage() {
  const { certificateId = '' } = useParams()
  const [certificate, setCertificate] = useState<VerifiedCertificate | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    async function verify() {
      if (!supabase) {
        setError('Certificate verification is not configured.')
        setLoading(false)
        return
      }

      const { data, error: verifyError } = await supabase.rpc(
        'verify_certificate',
        { p_certificate_id: certificateId },
      )

      if (!active) return
      if (verifyError) {
        setError(`Could not verify this certificate: ${verifyError.message}`)
        setLoading(false)
        return
      }

      const row = Array.isArray(data) ? data[0] : null
      if (
        typeof row === 'object' &&
        row !== null &&
        typeof row.certificate_id === 'string' &&
        typeof row.student_name === 'string' &&
        (typeof row.student_code === 'string' || row.student_code === null) &&
        typeof row.course_title === 'string' &&
        typeof row.completion_date === 'string' &&
        typeof row.institute_name === 'string' &&
        (row.status === 'active' || row.status === 'revoked')
      ) {
        setCertificate({
          is_valid: row.is_valid === true,
          certificate_id: row.certificate_id,
          student_name: row.student_name,
          student_code: row.student_code,
          course_title: row.course_title,
          completion_date: row.completion_date,
          institute_name: row.institute_name,
          status: row.status,
        })
      }
      setLoading(false)
    }
    void verify()
    return () => {
      active = false
    }
  }, [certificateId])

  const valid = certificate?.is_valid === true
  return (
    <main className="system-state-page">
      <section className="approval-card certificate-verification" aria-live="polite">
        <span className={`approval-icon ${certificate && !valid ? 'approval-icon-error' : ''}`}>
          {valid ? <BadgeCheck size={28} /> : <ShieldAlert size={28} />}
        </span>
        <span className={`approval-badge ${certificate && !valid ? 'approval-badge-error' : ''}`}>
          {loading ? 'Verifying certificate' : valid ? 'Verified certificate' : 'Not verified'}
        </span>
        <h1>{loading ? 'Checking verification' : valid ? 'Certificate is valid' : 'Certificate could not be verified'}</h1>
        {error ? (
          <div className="notice notice-error" role="alert">{error}</div>
        ) : certificate ? (
          <dl className="approval-details">
            <div><dt>Certificate ID</dt><dd>{certificate.certificate_id}</dd></div>
            <div><dt>Student</dt><dd>{certificate.student_name}</dd></div>
            {certificate.student_code && <div><dt>Student ID</dt><dd>{certificate.student_code}</dd></div>}
            <div><dt>Course</dt><dd>{certificate.course_title}</dd></div>
            <div><dt>Completed</dt><dd>{formatCompletionDate(certificate.completion_date)}</dd></div>
            <div><dt>Institute</dt><dd>{certificate.institute_name}</dd></div>
            {!valid && <div><dt>Status</dt><dd>Revoked</dd></div>}
          </dl>
        ) : !loading ? (
          <p className="approval-description">
            No certificate matches this verification ID.
          </p>
        ) : (
          <p className="approval-description">Checking the institute&apos;s certificate register…</p>
        )}
        <Link className="approval-back" to="/">
          <ArrowLeft size={14} />
          INNOVEXA.LMS
        </Link>
      </section>
    </main>
  )
}

export default CertificateVerificationPage
