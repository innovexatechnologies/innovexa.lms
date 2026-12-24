import { useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowRight, CheckCircle2, LockKeyhole, Mail } from 'lucide-react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../auth/useAuth'

function PasswordRecoveryPage() {
  const { pathname } = useLocation()
  const { session, loading } = useAuth()
  const isReset = pathname === '/reset-password'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  if (isReset && !loading && !session) {
    return <Navigate to="/forgot-password" replace />
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setMessage('')

    if (!supabase) {
      setError(
        'Supabase is not configured. Set the frontend environment variables and restart Vite.',
      )
      return
    }

    if (isReset && password !== confirmPassword) {
      setError('Your passwords do not match.')
      return
    }

    setSubmitting(true)
    try {
      if (isReset) {
        const { error: resetError } = await supabase.auth.updateUser({ password })
        if (resetError) throw resetError
        setMessage('Your password has been updated. You can now sign in.')
      } else {
        const { error: requestError } = await supabase.auth.resetPasswordForEmail(
          email.trim(),
          { redirectTo: `${window.location.origin}/reset-password` },
        )
        if (requestError) throw requestError
        setMessage('If an account matches that email, a password reset link has been sent.')
      }
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'We could not complete your request. Please try again.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="recovery-page">
      <section className="recovery-card">
        <Link className="auth-back" to="/">
          <ArrowLeft size={16} />
          All portals
        </Link>
        <span className="portal-icon portal-icon-admin recovery-icon">
          {isReset ? <LockKeyhole size={21} /> : <Mail size={21} />}
        </span>
        <h1>{isReset ? 'Choose a new password' : 'Reset your password'}</h1>
        <p className="recovery-description">
          {isReset
            ? 'Choose a new password for your INNOVEXA.LMS account.'
            : 'Enter your account email and we’ll send you a secure password reset link.'}
        </p>
        <form className="form-stack" onSubmit={handleSubmit}>
          {isReset ? (
            <>
              <div>
                <label className="field-label" htmlFor="newPassword">
                  New password
                </label>
                <input
                  autoComplete="new-password"
                  className="form-input recovery-input"
                  id="newPassword"
                  minLength={12}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="At least 12 characters"
                  required
                  type="password"
                  value={password}
                />
              </div>
              <div>
                <label className="field-label" htmlFor="confirmNewPassword">
                  Confirm new password
                </label>
                <input
                  autoComplete="new-password"
                  className="form-input recovery-input"
                  id="confirmNewPassword"
                  minLength={12}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  placeholder="Enter the new password again"
                  required
                  type="password"
                  value={confirmPassword}
                />
              </div>
            </>
          ) : (
            <div>
              <label className="field-label" htmlFor="recoveryEmail">
                Email address
              </label>
              <input
                autoComplete="email"
                className="form-input recovery-input"
                id="recoveryEmail"
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                required
                type="email"
                value={email}
              />
            </div>
          )}

          {error && (
            <div className="notice notice-error" role="alert">
              <span>{error}</span>
            </div>
          )}
          {message && (
            <div className="notice notice-success" role="status">
              <CheckCircle2 size={16} />
              <span>{message}</span>
            </div>
          )}

          <button className="submit-button" disabled={submitting || loading} type="submit">
            {submitting
              ? 'Please wait...'
              : isReset
                ? 'Update password'
                : 'Send reset link'}
            {!submitting && <ArrowRight size={16} />}
          </button>
        </form>
        {message && isReset && (
          <Link className="recovery-signin" to="/">
            Return to portal selection
          </Link>
        )}
      </section>
    </main>
  )
}

export default PasswordRecoveryPage
