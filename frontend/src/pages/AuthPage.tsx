import { useCallback, useState, type FormEvent } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  LockKeyhole,
  Mail,
  ShieldCheck,
  UserRound,
} from 'lucide-react'
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import { useAccessRequestStatus } from '../auth/useAccessRequestStatus'
import { confirmationRedirectUrl } from '../services/accessRequestService'
import { supabase, type PortalRole } from '../lib/supabase'
import logoUrl from '../../../assets/logo.jpg'

type RoleDetails = {
  name: string
  signUp: boolean
  eyebrow: string
  headline: string
  highlight: string
  description: string
  signupTitle: string
  signupDescription: string
  points: string[]
}

const roleDetails: Record<PortalRole, RoleDetails> = {
  admin: {
    name: 'Admin',
    signUp: false,
    eyebrow: 'Institute administration',
    headline: 'Lead learning',
    highlight: 'with confidence.',
    description: 'Sign in to manage your learning institute.',
    signupTitle: '',
    signupDescription: '',
    points: [
      'Coordinate students, teachers, and courses',
      'Oversee programs and institute activity',
      'Keep access secure and organized',
    ],
  },
  student: {
    name: 'Student',
    signUp: true,
    eyebrow: 'Student learning space',
    headline: 'Learn by building.',
    highlight: 'Bring ideas to life.',
    description:
      'Sign in to continue learning and building your skills.',
    signupTitle: 'Create your student account',
    signupDescription:
      'Start your app-development journey with guided lessons and hands-on projects.',
    points: [
      'Learn app development step by step',
      'Practice coding through real projects',
      'See your skills and confidence grow',
    ],
  },
  teacher: {
    name: 'Teacher',
    signUp: true,
    eyebrow: 'For educators and mentors',
    headline: 'Inspire the next',
    highlight: 'generation of builders.',
    description:
      'Sign in to shape courses, guide practical work, and help learners make progress.',
    signupTitle: 'Create your teacher account',
    signupDescription:
      'Share your expertise and guide learners from their first lesson to finished projects.',
    points: [
      'Create engaging app-development lessons',
      'Guide projects with meaningful feedback',
      'Support learners as their skills grow',
    ],
  },
}

function isPortalRole(value: string | undefined): value is PortalRole {
  return value === 'admin' || value === 'student' || value === 'teacher'
}

function AuthPage({ fixedRole }: { fixedRole?: PortalRole } = {}) {
  const { role: routeRole } = useParams()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { session, profile, loading, refreshProfile, signOut } = useAuth()
  const isSignup = pathname.startsWith('/signup/')
  const roleParam = fixedRole ?? routeRole
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isResendingConfirmation, setIsResendingConfirmation] = useState(false)
  const [canResendConfirmation, setCanResendConfirmation] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [requestWaiting, setRequestWaiting] = useState(false)
  const [requestEmail, setRequestEmail] = useState('')
  const [requestPassword, setRequestPassword] = useState('')

  const role = isPortalRole(roleParam) ? roleParam : 'student'
  const handleApproved = useCallback((approvedRole: PortalRole) => {
    navigate(`/dashboard/${approvedRole}`, { replace: true })
  }, [navigate])
  const accessRequest = useAccessRequestStatus({
    enabled: requestWaiting,
    email: requestEmail,
    password: requestPassword,
    role,
    session,
    refreshProfile,
    onApproved: handleApproved,
  })

  if (!isPortalRole(roleParam) || (isSignup && !roleDetails[roleParam].signUp)) {
    return <Navigate to="/" replace />
  }

  const details = roleDetails[role]

  if (!loading && session && profile && !requestWaiting) {
    if (profile.approval_status !== 'approved') {
      return <Navigate to="/approval" replace />
    }
    return <Navigate to={`/dashboard/${profile.role}`} replace />
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setSuccess('')
    setCanResendConfirmation(false)

    if (isSignup && password !== confirmPassword) {
      setError('Your passwords do not match. Please check and try again.')
      return
    }

    setIsSubmitting(true)

    try {
      if (!supabase) {
        throw new Error(
          'Supabase is not configured. Set the frontend environment variables and restart Vite.',
        )
      }

      if (isSignup) {
        if (role === 'admin') {
          setError('Admin accounts are created securely by the institute.')
          return
        }

        const { data, error: signupError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: confirmationRedirectUrl(),
            data: {
              full_name: fullName.trim(),
              requested_role: role,
            },
          },
        })
        if (signupError) throw signupError

        setRequestEmail(email.trim())
        setRequestPassword(password)
        setRequestWaiting(true)
        if (data.session) {
          await refreshProfile(data.session)
        }
        setSuccess('')
      } else {
        const { data, error: signinError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        })
        if (signinError?.code === 'email_not_confirmed') {
          setCanResendConfirmation(true)
          throw new Error(
            'Confirm your email before signing in. Check your inbox and spam folder, or resend the confirmation email below.',
          )
        }
        if (signinError) throw signinError

        const signedInProfile = await refreshProfile(data.session).catch(async (profileError: unknown) => {
          await signOut()
          throw profileError
        })
        if (signedInProfile.role !== role) {
          await signOut()
          throw new Error(`This account does not belong to the ${details.name} portal.`)
        }

        if (signedInProfile.approval_status === 'approved') {
          navigate(`/dashboard/${signedInProfile.role}`, { replace: true })
          return
        }

        if (!data.session) {
          throw new Error('Your session could not be created. Please try again.')
        }
        navigate('/approval', { replace: true })
      }
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'We could not complete your request. Please try again.',
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleResendConfirmation() {
    if (!supabase) {
      setError(
        'Supabase is not configured. Set the frontend environment variables and restart Vite.',
      )
      return
    }

    const normalizedEmail = email.trim()
    if (!normalizedEmail) {
      setError('Enter your email address before requesting a confirmation link.')
      return
    }

    setIsResendingConfirmation(true)
    setError('')
    setSuccess('')
    try {
      const { error: resendError } = await supabase.auth.resend({
        type: 'signup',
        email: normalizedEmail,
        options: {
          emailRedirectTo: confirmationRedirectUrl(),
        },
      })
      if (resendError) throw resendError

      setCanResendConfirmation(false)
      setSuccess(
        `A new confirmation link was sent to ${normalizedEmail}. Open it before signing in to check your approval status.`,
      )
    } catch (resendError) {
      setError(
        resendError instanceof Error
          ? resendError.message
          : 'We could not resend the confirmation email. Please try again.',
      )
    } finally {
      setIsResendingConfirmation(false)
    }
  }

  function resetForm() {
    setFullName('')
    setEmail('')
    setPassword('')
    setConfirmPassword('')
    setError('')
    setSuccess('')
    setCanResendConfirmation(false)
  }

  if (requestWaiting) {
    const rejected = accessRequest.status === 'rejected'
    const suspended = accessRequest.status === 'suspended'
    const approved = accessRequest.status === 'approved'
    return (
      <main className="approval-page">
        <section className="approval-card" aria-live="polite">
          <span className={`approval-icon ${rejected || suspended ? 'approval-icon-error' : ''}`}>
            {rejected || suspended ? <ShieldCheck size={27} /> : <KeyRound size={27} />}
          </span>
          <span className={`approval-badge ${rejected || suspended ? 'approval-badge-error' : ''}`}>
            {approved ? 'Approved' : rejected ? 'Request declined' : suspended ? 'Access suspended' : 'Pending approval'}
          </span>
          <h1>
            {approved
              ? 'Opening your dashboard'
              : rejected
                ? 'Your request was not approved'
                : suspended
                  ? 'Your access is paused'
                  : 'Waiting for approval'}
          </h1>
          <p className="approval-description">
            {rejected
              ? accessRequest.rejectionReason || 'Your access request was declined.'
              : suspended
                ? 'Please contact the institute for assistance.'
                : 'Keep this tab open. Confirm the email link in your inbox; this tab will update automatically and enter your dashboard when approved.'}
          </p>
          {accessRequest.error && (
            <div className="notice notice-error" role="alert">{accessRequest.error}</div>
          )}
          <div className="approval-actions">
            {!rejected && !suspended && (
              <button
                className="submit-button"
                disabled={accessRequest.checking}
                onClick={() => accessRequest.revalidate()}
                type="button"
              >
                {accessRequest.checking ? 'Checking…' : 'Refresh status'}
              </button>
            )}
            <button
              className="approval-logout"
              onClick={() => {
                setRequestWaiting(false)
                setRequestPassword('')
                setRequestEmail('')
              }}
              type="button"
            >
              Back to request form
            </button>
          </div>
        </section>
      </main>
    )
  }

  return (
    <main className="app-shell">
      <aside className="brand-panel">
        <div className="brand-header">
          <img className="brand-logo" src={logoUrl} alt="Innovexa Technologies logo" />
          <div>
            <p className="brand-name">INNOVEXA.LMS</p>
            <p className="brand-caption">Innovexa Technologies</p>
          </div>
        </div>
        <div className="brand-content">
          <span className="eyebrow">
            <span className="eyebrow-dot" />
            {details.eyebrow}
          </span>
          <h1>
            {details.headline}
            <br />
            <span>{details.highlight}</span>
          </h1>
          <p className="brand-description">{isSignup ? details.signupDescription : details.description}</p>
          <ul className="brand-points">
            {details.points.map((point) => (
              <li key={point}>
                <span className="point-icon">
                  <CheckCircle2 size={15} />
                </span>
                {point}
              </li>
            ))}
          </ul>
        </div>
        <div className="brand-footer">
          <span>INNOVEXA.LMS</span>
          <span>Innovexa Technologies</span>
        </div>
      </aside>

      <section className="portal-panel auth-panel">
        <div className="portal-content">
          <div className="mobile-brand">
            <img className="brand-logo" src={logoUrl} alt="Innovexa Technologies logo" />
            <div>
              <p className="brand-name">INNOVEXA.LMS</p>
              <p className="brand-caption">Learn. Grow. Innovate.</p>
            </div>
          </div>

          <button className="auth-back" type="button" onClick={() => navigate('/')}>
            <ArrowLeft size={16} />
            All portals
          </button>

          <div className="auth-card">
            <>
                <div className="auth-title-row">
                  <span
                    className={`portal-icon ${role === 'admin' ? 'portal-icon-admin' : role === 'teacher' ? 'portal-icon-teacher' : ''}`}
                  >
                    {role === 'admin' ? (
                      <ShieldCheck size={21} />
                    ) : role === 'teacher' ? (
                      <KeyRound size={21} />
                    ) : (
                      <UserRound size={21} />
                    )}
                  </span>
                  <div>
                    <h2>
                      {isSignup ? details.signupTitle : `${details.name} sign in`}
                    </h2>
                    <p>
                      {isSignup
                        ? details.signupDescription
                        : details.description}
                    </p>
                  </div>
                </div>

                <form className="form-stack" onSubmit={handleSubmit}>
                  {isSignup && (
                    <div>
                      <label className="field-label" htmlFor="fullName">
                        Full name
                      </label>
                      <div className="input-wrap">
                        <UserRound className="input-icon" size={17} />
                        <input
                          autoComplete="name"
                          className="form-input"
                          id="fullName"
                          maxLength={120}
                          minLength={2}
                          onChange={(event) => setFullName(event.target.value)}
                          placeholder="Enter your full name"
                          required
                          value={fullName}
                        />
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="field-label" htmlFor="email">
                      Email address
                    </label>
                    <div className="input-wrap">
                      <Mail className="input-icon" size={17} />
                      <input
                        autoComplete="email"
                        className="form-input"
                        id="email"
                        onChange={(event) => {
                          setEmail(event.target.value)
                          setCanResendConfirmation(false)
                          setError('')
                          setSuccess('')
                        }}
                        placeholder="you@example.com"
                        required
                        type="email"
                        value={email}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="field-label" htmlFor="password">
                      Password
                    </label>
                    <div className="input-wrap">
                      <LockKeyhole className="input-icon" size={17} />
                      <input
                        autoComplete={isSignup ? 'new-password' : 'current-password'}
                        className="form-input password-input"
                        id="password"
                        minLength={12}
                        onChange={(event) => setPassword(event.target.value)}
                        placeholder={isSignup ? 'At least 12 characters' : 'Enter your password'}
                        required
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                      />
                      <button
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="password-toggle"
                        onClick={() => setShowPassword((visible) => !visible)}
                        type="button"
                      >
                        {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                      </button>
                    </div>
                  </div>

                  {isSignup && (
                    <div>
                      <label className="field-label" htmlFor="confirmPassword">
                        Confirm password
                      </label>
                      <div className="input-wrap">
                        <LockKeyhole className="input-icon" size={17} />
                        <input
                          autoComplete="new-password"
                          className="form-input password-input"
                          id="confirmPassword"
                          minLength={12}
                          onChange={(event) => setConfirmPassword(event.target.value)}
                          placeholder="Enter your password again"
                          required
                          type={showConfirmPassword ? 'text' : 'password'}
                          value={confirmPassword}
                        />
                        <button
                          aria-label={
                            showConfirmPassword
                              ? 'Hide confirmation password'
                              : 'Show confirmation password'
                          }
                          className="password-toggle"
                          onClick={() =>
                            setShowConfirmPassword((visible) => !visible)
                          }
                          type="button"
                        >
                          {showConfirmPassword ? (
                            <EyeOff size={17} />
                          ) : (
                            <Eye size={17} />
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                  {!isSignup && (
                    <div className="form-meta">
                      <span className="secure-note">
                        <ShieldCheck size={14} />
                        Secure {details.name.toLowerCase()} access
                      </span>
                      <Link className="form-link" to="/forgot-password">
                        Forgot password?
                      </Link>
                    </div>
                  )}

                  {error && (
                    <div className="notice notice-error" role="alert">
                      <ShieldCheck size={16} />
                      <span>{error}</span>
                    </div>
                  )}
                  {!isSignup && canResendConfirmation && (
                    <button
                      className="auth-resend-button"
                      disabled={isResendingConfirmation || isSubmitting}
                      onClick={() => void handleResendConfirmation()}
                      type="button"
                    >
                      <Mail size={15} />
                      {isResendingConfirmation ? 'Sending confirmation link…' : 'Resend confirmation email'}
                    </button>
                  )}
                  {success && (
                    <div className="notice notice-success" role="status">
                      <CheckCircle2 size={16} />
                      <span>{success}</span>
                    </div>
                  )}

                  <button
                    className="submit-button"
                    disabled={isSubmitting || isResendingConfirmation || loading}
                    type="submit"
                  >
                    {isSubmitting
                      ? 'Please wait...'
                      : isSignup
                        ? 'Create account'
                        : 'Sign in to portal'}
                    {!isSubmitting && <ArrowRight size={16} />}
                  </button>
                </form>

                {details.signUp ? (
                  <p className="auth-switch">
                    {isSignup ? 'Already have an account?' : 'New to Innovexa?'}{' '}
                    <Link
                      className="form-link"
                      onClick={resetForm}
                      to={`/${isSignup ? 'login' : 'signup'}/${role}`}
                    >
                      {isSignup ? 'Sign in' : 'Create an account'}
                    </Link>
                  </p>
                ) : (
                  <p className="admin-provision-note">
                    Admin accounts are created securely by the institute. Public admin
                    registration is not available.
                  </p>
                )}
                <p className="auth-legal">
                  By continuing, you agree to use the INNOVEXA.LMS platform responsibly.
                </p>
            </>
          </div>
        </div>
      </section>
    </main>
  )
}

export default AuthPage
