import { useEffect, useState } from 'react'
import { CheckCircle2, Clock3, ShieldX, X } from 'lucide-react'
import type { ApprovalStatus } from '../lib/supabase'
import {
  broadcastAccessRequestStatus,
  completeEmailConfirmation,
} from '../services/accessRequestService'

export default function EmailConfirmationStatusPage() {
  const [status, setStatus] = useState<ApprovalStatus | null>(null)
  const [rejectionReason, setRejectionReason] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [closeBlocked, setCloseBlocked] = useState(false)

  useEffect(() => {
    let active = true
    void completeEmailConfirmation()
      .then((profile) => {
        if (!active) return
        setStatus(profile.approval_status)
        setRejectionReason(profile.rejection_reason)
        broadcastAccessRequestStatus(profile)
      })
      .catch((confirmationError: unknown) => {
        if (active) {
          setError(
            confirmationError instanceof Error
              ? confirmationError.message
              : 'This confirmation link is invalid or has expired.',
          )
        }
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!status && !error) return
    const timer = window.setTimeout(() => {
      window.close()
      setCloseBlocked(true)
    }, 1800)
    return () => window.clearTimeout(timer)
  }, [error, status])

  const label = status === 'approved'
    ? 'Approved'
    : status === 'rejected'
      ? 'Rejected'
      : status === 'suspended'
        ? 'Suspended'
        : 'Pending'

  return (
    <main className="approval-page">
      <section className="approval-card" aria-live="polite">
        <span className={`approval-icon ${error || status === 'rejected' ? 'approval-icon-error' : ''}`}>
          {error || status === 'rejected'
            ? <ShieldX size={27} />
            : status === 'approved'
              ? <CheckCircle2 size={27} />
              : <Clock3 size={27} />}
        </span>
        <span className={`approval-badge ${error || status === 'rejected' ? 'approval-badge-error' : ''}`}>
          {error ? 'Confirmation error' : label}
        </span>
        <h1>{error ? 'Could not confirm this link' : status ? `Request ${label.toLowerCase()}` : 'Checking confirmation'}</h1>
        <p className="approval-description">
          {error
            ? error
            : status === 'rejected'
              ? rejectionReason || 'Your access request was declined.'
              : status === 'approved'
                ? 'Your access request is approved. Return to your original tab to enter your dashboard.'
                : status === 'suspended'
                  ? 'Your access is suspended. Contact the institute for help.'
                  : 'Email confirmed. Your access request is pending institute approval.'}
        </p>
        {closeBlocked && (
          <p className="confirmation-status-fallback">
            This browser blocked automatic closing. Return to your original tab or close this tab manually.
          </p>
        )}
        <button
          className="dashboard-secondary-button"
          onClick={() => window.close()}
          type="button"
        >
          <X size={15} /> Close tab
        </button>
      </section>
    </main>
  )
}
