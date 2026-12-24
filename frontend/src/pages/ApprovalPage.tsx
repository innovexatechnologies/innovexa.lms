import { useState } from 'react'
import { ArrowLeft, CheckCircle2, Clock3, LogOut, RefreshCw, ShieldX } from 'lucide-react'
import { Link, Navigate } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import type { PortalRole } from '../lib/supabase'

const roleNames: Record<PortalRole, string> = {
  admin: 'Administrator',
  teacher: 'Teacher',
  student: 'Student',
}

function ApprovalPage() {
  const { session, profile, loading, error, refreshProfile, signOut } = useAuth()
  const [refreshing, setRefreshing] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const [actionError, setActionError] = useState('')

  if (!loading && !session) return <Navigate to="/" replace />
  if (!loading && profile?.approval_status === 'approved') {
    return <Navigate to={`/dashboard/${profile.role}`} replace />
  }

  async function handleRefresh() {
    setRefreshing(true)
    setActionError('')
    try {
      await refreshProfile()
    } catch (refreshError) {
      setActionError(
        refreshError instanceof Error
          ? refreshError.message
          : 'Could not refresh your approval status.',
      )
    } finally {
      setRefreshing(false)
    }
  }

  async function handleLogout() {
    setLoggingOut(true)
    setActionError('')
    try {
      await signOut()
    } catch (logoutError) {
      setActionError(
        logoutError instanceof Error ? logoutError.message : 'Could not sign out.',
      )
      setLoggingOut(false)
    }
  }

  const rejected = profile?.approval_status === 'rejected'
  const suspended = profile?.approval_status === 'suspended'
  const pending = profile?.approval_status === 'pending'

  return (
    <main className="approval-page">
      <section className="approval-card" aria-live="polite">
        <span className={`approval-icon ${rejected || suspended || (!loading && !profile) ? 'approval-icon-error' : ''}`}>
          {rejected || suspended || (!loading && !profile) ? (
            <ShieldX size={27} />
          ) : (
            <Clock3 size={27} />
          )}
        </span>
        <span className={`approval-badge ${rejected || suspended || (!loading && !profile) ? 'approval-badge-error' : ''}`}>
          {loading
            ? 'Checking account'
            : rejected
              ? 'Request declined'
              : suspended
                ? 'Account suspended'
                : pending
                  ? 'Pending approval'
                  : 'Status unavailable'}
        </span>
        <h1>
          {loading
            ? 'Checking your status'
            : rejected
              ? 'Your request was not approved'
              : suspended
                ? 'Your access is paused'
                : pending
                  ? 'Thanks for signing up'
                  : 'We couldn’t confirm your status'}
        </h1>
        <p className="approval-description">
          {loading
            ? 'Please wait while we check the latest account status.'
            : rejected
              ? profile?.rejection_reason ||
                'Your account request was declined. Contact the institute if you need more information.'
              : suspended
                ? 'This account is currently suspended. Please contact the institute for assistance.'
                : pending
                  ? 'Your account is waiting for admin approval. Once approved, sign in again to access your dashboard.'
                  : 'We could not load your account profile, so your approval status is unknown. Refresh the status or contact the institute for help.'}
        </p>

        {profile && (
          <dl className="approval-details">
            <div>
              <dt>Name</dt>
              <dd>{profile.full_name}</dd>
            </div>
            <div>
              <dt>Email</dt>
              <dd>{profile.email}</dd>
            </div>
            <div>
              <dt>Requested portal</dt>
              <dd>{roleNames[profile.role]}</dd>
            </div>
          </dl>
        )}

        {(error || actionError) && (
          <div className="notice notice-error" role="alert">
            <ShieldX size={16} />
            <span>{actionError || error}</span>
          </div>
        )}

        <div className="approval-actions">
          {!rejected && !suspended && (
            <button
              className="submit-button"
              disabled={loading || refreshing}
              onClick={() => void handleRefresh()}
              type="button"
            >
              <RefreshCw className={refreshing ? 'spin-icon' : ''} size={16} />
              {refreshing ? 'Refreshing...' : 'Refresh status'}
            </button>
          )}
          <button
            className="approval-logout"
            disabled={loggingOut}
            onClick={() => void handleLogout()}
            type="button"
          >
            <LogOut size={16} />
            {loggingOut ? 'Signing out...' : 'Log out'}
          </button>
        </div>
        <Link className="approval-back" to="/">
          <ArrowLeft size={14} />
          Back to portal selection
        </Link>
        {profile?.approval_status === 'approved' && (
          <span className="sr-only">
            <CheckCircle2 />
          </span>
        )}
      </section>
    </main>
  )
}

export default ApprovalPage
