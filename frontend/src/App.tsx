import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './auth/AuthContext'
import { useAuth } from './auth/useAuth'
import ApprovalPage from './pages/ApprovalPage'
import AuthPage from './pages/AuthPage'
import PasswordRecoveryPage from './pages/PasswordRecoveryPage'
import PortalLanding from './pages/PortalLanding'
import CertificateVerificationPage from './pages/CertificateVerificationPage'
import EmailConfirmationStatusPage from './pages/EmailConfirmationStatusPage'
import { supabaseConfigurationError, type PortalRole } from './lib/supabase'

const PortalDashboard = lazy(() => import('./pages/PortalDashboard'))

function SessionRouter() {
  const { session, profile, loading, error, signOut } = useAuth()
  if (supabaseConfigurationError) {
    return (
      <main className="system-state-page">
        <section className="system-state-card">
          <span className="eyebrow">Supabase connection required</span>
          <h1>Finish connecting your project</h1>
          <p>{supabaseConfigurationError}</p>
          <p>
            Use the Supabase project URL and publishable key only. Never place a
            service-role or secret key in frontend configuration.
          </p>
        </section>
      </main>
    )
  }

  if (!loading && session && profile) {
    return (
      <Navigate
        to={profile.approval_status === 'approved' ? `/dashboard/${profile.role}` : '/approval'}
        replace
      />
    )
  }

  if (loading || session) {
    return (
      <main className="system-state-page">
        <section className="system-state-card" aria-live="polite">
          <span className="eyebrow">INNOVEXA.LMS</span>
          <h1>{loading ? 'Loading your account…' : 'Account profile unavailable'}</h1>
          <p>{loading ? 'Restoring your secure session.' : error}</p>
          {session && !loading && (
            <button className="submit-button" onClick={() => void signOut()} type="button">
              Sign out
            </button>
          )}
        </section>
      </main>
    )
  }

  return <PortalLanding />
}

function RoleRoute({ role }: { role: PortalRole }) {
  const { session, profile, loading, error } = useAuth()

  if (loading) {
    return (
      <main className="system-state-page">
        <section className="system-state-card" aria-live="polite">
          <span className="eyebrow">INNOVEXA.LMS</span>
          <h1>Checking your access…</h1>
        </section>
      </main>
    )
  }
  if (!session) return <Navigate to={`/login/${role}`} replace />
  if (!profile) {
    return (
      <main className="system-state-page">
        <section className="system-state-card">
          <h1>We couldn&apos;t verify your profile</h1>
          <p>{error || 'Please contact the institute for help.'}</p>
        </section>
      </main>
    )
  }
  if (profile.approval_status !== 'approved') return <Navigate to="/approval" replace />
  if (profile.role !== role) return <Navigate to={`/dashboard/${profile.role}`} replace />
  return <PortalDashboard />
}

function AppRoutes() {
  return (
    <Suspense
      fallback={
        <main className="system-state-page">
          <section className="system-state-card" aria-live="polite">
            <span className="eyebrow">INNOVEXA.LMS</span>
            <h1>Loading your portal…</h1>
          </section>
        </main>
      }
    >
      <Routes>
        <Route path="/" element={<SessionRouter />} />
        <Route path="/admin" element={<AuthPage fixedRole="admin" />} />
        <Route path="/login/:role" element={<AuthPage />} />
        <Route path="/signup/:role" element={<AuthPage />} />
        <Route path="/forgot-password" element={<PasswordRecoveryPage />} />
        <Route path="/reset-password" element={<PasswordRecoveryPage />} />
        <Route path="/auth/confirm-status" element={<EmailConfirmationStatusPage />} />
        <Route path="/verify/:certificateId" element={<CertificateVerificationPage />} />
        <Route path="/approval" element={<ApprovalPage />} />
        <Route path="/dashboard/admin/*" element={<RoleRoute role="admin" />} />
        <Route path="/dashboard/teacher/*" element={<RoleRoute role="teacher" />} />
        <Route path="/dashboard/student/*" element={<RoleRoute role="student" />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  )
}

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  )
}

export default App
