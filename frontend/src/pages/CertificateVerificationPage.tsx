import { useEffect, useState } from 'react'
import { ArrowLeft, BadgeCheck, ShieldAlert } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { verifyCertificateCode } from '../services/certificateService'

interface VerifiedCertificate {
  verification_status: 'active' | 'revoked' | 'not_found'
  certificate_code: string
  student_name_snapshot: string | null
  course_title_snapshot: string | null
  batch_name_snapshot: string | null
  certificate_type: 'completion' | 'excellence' | 'participation' | null
  approved_at: string | null
  issued_at: string | null
  revoked_at: string | null
  revoke_reason: string | null
}

function formatDate(value: string | null) {
  if (!value) return '—'
  const date = new Date(value)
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
      try {
        const verified = await verifyCertificateCode(certificateId)
        if (!active) return
        setCertificate(verified)
      } catch (verifyError) {
        if (!active) return
        setError(
          verifyError instanceof Error
            ? verifyError.message
            : 'Could not verify this certificate.',
        )
        setCertificate({
          verification_status: 'not_found',
          certificate_code: certificateId,
          student_name_snapshot: null,
          course_title_snapshot: null,
          batch_name_snapshot: null,
          certificate_type: null,
          approved_at: null,
          issued_at: null,
          revoked_at: null,
          revoke_reason: null,
        })
      } finally {
        if (active) setLoading(false)
      }
    }
    void verify()
    return () => {
      active = false
    }
  }, [certificateId])

  const valid = certificate?.verification_status === 'active'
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
            <div><dt>Certificate ID</dt><dd>{certificate.certificate_code}</dd></div>
            <div><dt>Student</dt><dd>{certificate.student_name_snapshot ?? 'Not available'}</dd></div>
            <div><dt>Course</dt><dd>{certificate.course_title_snapshot ?? 'Not available'}</dd></div>
            <div><dt>Batch / session</dt><dd>{certificate.batch_name_snapshot ?? 'Not available'}</dd></div>
            <div><dt>Certificate type</dt><dd>{certificate.certificate_type ?? 'Not available'}</dd></div>
            <div><dt>Approved</dt><dd>{formatDate(certificate.approved_at)}</dd></div>
            <div><dt>Issued</dt><dd>{formatDate(certificate.issued_at)}</dd></div>
            {certificate.verification_status === 'revoked' && (
              <>
                <div><dt>Revoked</dt><dd>{formatDate(certificate.revoked_at)}</dd></div>
                {certificate.revoke_reason && (
                  <div><dt>Reason</dt><dd>{certificate.revoke_reason}</dd></div>
                )}
              </>
            )}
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
