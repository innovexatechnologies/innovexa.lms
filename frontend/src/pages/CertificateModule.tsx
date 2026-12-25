import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  AlertCircle,
  ArrowDownToLine,
  Award,
  Check,
  Clipboard,
  Eye,
  ShieldCheck,
  X,
} from 'lucide-react'
import QRCode from 'qrcode'
import type { PortalRole, UserProfile } from '../lib/supabase'
import {
  approveCertificate,
  createCertificateSignedUrl,
  loadCertificateBatches,
  loadCertificateEligibleStudents,
  loadCertificates,
  rejectCertificate,
  requestCertificate,
  revokeCertificate,
  type CertificateBatch,
  type CertificateEligibleStudent,
  type CertificateRecord,
  type CertificateType,
} from '../services/certificateService'

function formatDate(value: string | null) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date)
}

function statusLabel(status: CertificateRecord['status']) {
  return status.replaceAll('_', ' ')
}

export function CertificateModule({
  profile,
  role,
}: {
  profile: UserProfile
  role: PortalRole
}) {
  const [records, setRecords] = useState<CertificateRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const [statusFilter, setStatusFilter] = useState<
    CertificateRecord['status'] | 'all'
  >(role === 'admin' ? 'pending_approval' : 'all')

  const refresh = useCallback(() => setRefreshKey((value) => value + 1), [])

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setError('')
      try {
        const next = await loadCertificates(role, profile.id)
        if (active) setRecords(next)
      } catch (loadError) {
        if (active) {
          setError(loadError instanceof Error ? loadError.message : 'Could not load certificates.')
        }
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [profile.id, refreshKey, role])

  const visibleRecords = useMemo(
    () => records.filter((record) =>
      statusFilter === 'all' || record.status === statusFilter,
    ),
    [records, statusFilter],
  )

  async function approve(record: CertificateRecord) {
    setError('')
    setNotice('')
    try {
      const result = await approveCertificate(record.id)
      setNotice(record.status === 'approved'
        ? `Certificate ${result.certificateCode} PDF generated.`
        : `Certificate ${result.certificateCode} approved and issued.`)
      refresh()
    } catch (approveError) {
      setError(approveError instanceof Error ? approveError.message : 'Could not approve the certificate.')
    }
  }

  async function reject(record: CertificateRecord, reason: string) {
    setError('')
    setNotice('')
    try {
      await rejectCertificate(record.id, reason)
      setNotice('Certificate request rejected.')
      refresh()
    } catch (rejectError) {
      setError(rejectError instanceof Error ? rejectError.message : 'Could not reject the certificate.')
    }
  }

  async function revoke(record: CertificateRecord, reason: string) {
    setError('')
    setNotice('')
    try {
      await revokeCertificate(record.id, reason)
      setNotice('Certificate revoked.')
      refresh()
    } catch (revokeError) {
      setError(revokeError instanceof Error ? revokeError.message : 'Could not revoke the certificate.')
    }
  }

  if (loading) {
    return <div className="table-loading"><span className="loading-spinner" /> Loading certificates…</div>
  }

  return (
    <div className="certificate-module">
      {error && <div className="notice notice-error" role="alert"><AlertCircle size={16} /> {error}</div>}
      {notice && <div className="notice notice-success" role="status"><Check size={16} /> {notice}</div>}

      {role === 'admin' && (
        <div className="certificate-admin-toolbar">
          <div>
            <h2>Certificate approval queue</h2>
            <p>Review eligible results and approve, reject, or revoke certificates.</p>
          </div>
          <label>
            Status
            <select
              onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}
              value={statusFilter}
            >
              <option value="all">All records</option>
              <option value="pending_approval">Pending approval</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
              <option value="revoked">Revoked</option>
            </select>
          </label>
        </div>
      )}
      {role === 'admin' && (
        <CertificateRequestForm
          onCreated={refresh}
          profileId={profile.id}
          role={role}
        />
      )}

      {role === 'teacher' && (
        <div className="certificate-teacher-toolbar">
          <div>
            <h2>Assigned batch certificates</h2>
            <p>Read-only certificate monitoring and recommendations for assigned batches.</p>
          </div>
        </div>
      )}
      {role === 'teacher' && (
        <CertificateRequestForm
          onCreated={refresh}
          profileId={profile.id}
          role={role}
        />
      )}

      {!visibleRecords.length ? (
        <div className="empty-state">
          <Award size={25} />
          <strong>No certificates found</strong>
          <span>
            {role === 'admin'
              ? 'Pending requests will appear here.'
              : 'Issued certificates for your account or assigned batches will appear here.'}
          </span>
        </div>
      ) : (
        <div className="certificate-module-grid">
          {visibleRecords.map((record) => (
            <CertificateCard
              key={record.id}
              onApprove={role === 'admin' ? () => void approve(record) : undefined}
              onReject={role === 'admin' ? (reason) => void reject(record, reason) : undefined}
              onRevoke={role === 'admin' ? (reason) => void revoke(record, reason) : undefined}
              record={record}
              role={role}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function CertificateCard({
  record,
  role,
  onApprove,
  onReject,
  onRevoke,
}: {
  record: CertificateRecord
  role: PortalRole
  onApprove?: () => void
  onReject?: (reason: string) => void
  onRevoke?: (reason: string) => void
}) {
  const [reason, setReason] = useState('')
  const [action, setAction] = useState<'reject' | 'revoke' | null>(null)
  const [qrUrl, setQrUrl] = useState('')
  const [downloadError, setDownloadError] = useState('')

  useEffect(() => {
    let active = true
    if (!record.certificate_code) return
    const url = `${window.location.origin}/verify/${encodeURIComponent(record.certificate_code)}`
    void QRCode.toDataURL(url, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 192,
      color: { dark: '#102943', light: '#ffffff' },
    }).then((dataUrl) => {
      if (active) setQrUrl(dataUrl)
    })
    return () => {
      active = false
    }
  }, [record.certificate_code])

  async function download() {
    if (!record.storage_path) {
      setDownloadError('The PDF is not available yet.')
      return
    }
    try {
      const url = await createCertificateSignedUrl(record.storage_path)
      window.open(url, '_blank', 'noopener,noreferrer')
    } catch (downloadErrorValue) {
      setDownloadError(
        downloadErrorValue instanceof Error
          ? downloadErrorValue.message
          : 'Could not open the certificate PDF.',
      )
    }
  }

  async function copyLink() {
    if (!record.certificate_code) return
    const url = `${window.location.origin}/verify/${encodeURIComponent(record.certificate_code)}`
    try {
      await navigator.clipboard.writeText(url)
    } catch (copyError) {
      setDownloadError(
        copyError instanceof Error ? copyError.message : 'Could not copy the verification link.',
      )
    }
  }

  const verificationUrl = record.certificate_code
    ? `${window.location.origin}/verify/${encodeURIComponent(record.certificate_code)}`
    : ''

  return (
    <article className="certificate-module-card">
      <div className="certificate-module-card-heading">
        <div>
          <span className="certificate-module-type">{record.certificate_type}</span>
          <h3>{record.student_name_snapshot}</h3>
          <p>{record.course_title_snapshot} · {record.batch_name_snapshot}</p>
        </div>
        <span className={`status-pill status-${record.status}`}>{statusLabel(record.status)}</span>
      </div>
      <dl className="certificate-module-details">
        <div><dt>Certificate code</dt><dd>{record.certificate_code ?? 'Pending generation'}</dd></div>
        <div><dt>Completion date</dt><dd>{formatDate(record.completion_date)}</dd></div>
        <div><dt>Final result</dt><dd>
          {record.final_percentage !== null ? `${record.final_percentage.toFixed(2)}%` : '—'}
          {record.final_grade ? ` · ${record.final_grade}` : ''}
        </dd></div>
        {record.rejection_reason && (
          <div><dt>Rejection reason</dt><dd>{record.rejection_reason}</dd></div>
        )}
        {record.revoke_reason && (
          <div><dt>Revoke reason</dt><dd>{record.revoke_reason}</dd></div>
        )}
      </dl>

      {qrUrl && record.certificate_code && (
        <div className="certificate-module-qr">
          <img alt={`QR verification for ${record.certificate_code}`} src={qrUrl} />
          <div>
            <strong>Verification link</strong>
            <span>{verificationUrl}</span>
            <button className="dashboard-text-link" onClick={() => void copyLink()} type="button">
              <Clipboard size={14} /> Copy link
            </button>
          </div>
        </div>
      )}

      {downloadError && <div className="notice notice-error" role="alert">{downloadError}</div>}

      {role === 'student' && record.status === 'approved' && (
        <button className="dashboard-primary-button" onClick={() => void download()} type="button">
          <ArrowDownToLine size={15} /> Download PDF
        </button>
      )}

      {role === 'admin' && record.status === 'pending_approval' && (
        <div className="certificate-module-actions">
          <button className="dashboard-primary-button" onClick={onApprove} type="button">
            <ShieldCheck size={15} /> Approve & issue
          </button>
          <button
            className="dashboard-secondary-button"
            onClick={() => setAction('reject')}
            type="button"
          >
            <X size={15} /> Reject / hold
          </button>
        </div>
      )}

      {role === 'admin' && record.status === 'approved' && (
        <div className="certificate-module-actions">
          <button className="dashboard-secondary-button" onClick={onApprove} type="button">
            <ArrowDownToLine size={15} /> Regenerate PDF
          </button>
          <button
            className="dashboard-danger-button"
            onClick={() => setAction('revoke')}
            type="button"
          >
            <X size={15} /> Revoke certificate
          </button>
        </div>
      )}

      {action && (
        <form
          className="certificate-module-reason"
          onSubmit={(event) => {
            event.preventDefault()
            if (!reason.trim()) return
            if (action === 'reject') onReject?.(reason)
            if (action === 'revoke') onRevoke?.(reason)
            setAction(null)
          }}
        >
          <label>
            {action === 'reject' ? 'Rejection reason' : 'Revoke reason'}
            <textarea
              maxLength={500}
              onChange={(event) => setReason(event.target.value)}
              required
              rows={3}
              value={reason}
            />
          </label>
          <div>
            <button className="dashboard-secondary-button" onClick={() => setAction(null)} type="button">
              Cancel
            </button>
            <button className="dashboard-danger-button" type="submit">
              Confirm
            </button>
          </div>
        </form>
      )}
    </article>
  )
}

function CertificateRequestForm({
  onCreated,
  profileId,
  role,
}: {
  onCreated: () => void
  profileId: string
  role: 'admin' | 'teacher'
}) {
  const [batches, setBatches] = useState<CertificateBatch[]>([])
  const [students, setStudents] = useState<CertificateEligibleStudent[]>([])
  const [batchId, setBatchId] = useState('')
  const [studentId, setStudentId] = useState('')
  const [certificateType, setCertificateType] = useState<CertificateType>('completion')
  const [saving, setSaving] = useState(false)
  const [loadingBatches, setLoadingBatches] = useState(true)
  const [loadingStudents, setLoadingStudents] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    async function loadBatches() {
      setLoadingBatches(true)
      setError('')
      try {
        const nextBatches = await loadCertificateBatches(role, profileId)
        if (!active) return
        setBatches(nextBatches)
        setBatchId((current) =>
          nextBatches.some((batch) => batch.id === current)
            ? current
            : nextBatches[0]?.id ?? '',
        )
      } catch (loadError) {
        if (active) {
          setError(loadError instanceof Error ? loadError.message : 'Could not load batches.')
        }
      } finally {
        if (active) setLoadingBatches(false)
      }
    }
    void loadBatches()
    return () => {
      active = false
    }
  }, [profileId, role])

  useEffect(() => {
    let active = true
    if (!batchId) {
      return () => {
        active = false
      }
    }
    async function loadStudents() {
      setLoadingStudents(true)
      setError('')
      try {
        const nextStudents = await loadCertificateEligibleStudents(batchId)
        if (active) setStudents(nextStudents)
      } catch (loadError) {
        if (active) {
          setError(loadError instanceof Error ? loadError.message : 'Could not load students.')
        }
      } finally {
        if (active) setLoadingStudents(false)
      }
    }
    void loadStudents()
    return () => {
      active = false
    }
  }, [batchId])

  async function recommend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      await requestCertificate({
        studentId,
        batchId,
        certificateType,
      })
      onCreated()
      setStudents((current) => current.filter((student) => student.id !== studentId))
      setStudentId('')
    } catch (recommendError) {
      setError(recommendError instanceof Error ? recommendError.message : 'Could not recommend.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="certificate-recommend-form" onSubmit={(event) => void recommend(event)}>
      {error && <div className="notice notice-error" role="alert">{error}</div>}
      <label>
        Course / batch
        <select
          disabled={loadingBatches || !batches.length}
          onChange={(event) => {
            setStudents([])
            setStudentId('')
            setBatchId(event.target.value)
          }}
          required
          value={batchId}
        >
          <option value="">{loadingBatches ? 'Loading courses…' : 'Select a course'}</option>
          {batches.map((batch) => (
            <option key={batch.id} value={batch.id}>{batch.title}</option>
          ))}
        </select>
      </label>
      <label>
        Approved student
        <select
          disabled={!batchId || loadingStudents || !students.length}
          onChange={(event) => setStudentId(event.target.value)}
          required
          value={studentId}
        >
          <option value="">
            {loadingStudents ? 'Loading students…' : 'Select an enrolled student'}
          </option>
          {students.map((student) => (
            <option key={student.id} value={student.id}>
              {student.full_name}{student.unique_code ? ` · ${student.unique_code}` : ''}
            </option>
          ))}
        </select>
      </label>
      <label>
        Type
        <select
          onChange={(event) => setCertificateType(event.target.value as CertificateType)}
          value={certificateType}
        >
          <option value="completion">Completion</option>
          <option value="excellence">Excellence</option>
          <option value="participation">Participation</option>
        </select>
      </label>
      <button className="dashboard-primary-button" disabled={saving} type="submit">
        <Eye size={15} /> {role === 'admin' ? 'Create approval request' : 'Recommend'}
      </button>
    </form>
  )
}
