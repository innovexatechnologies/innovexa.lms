import {
  ArrowRight,
  BookOpenCheck,
  Code2,
  GraduationCap,
  ShieldCheck,
  Sparkles,
  UsersRound,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import logoUrl from '../../../assets/logo.jpg'

const portals = [
  {
    title: 'Student portal',
    description: 'Continue your courses, practice coding, and track your progress.',
    role: 'student',
    action: 'Student sign in',
    icon: GraduationCap,
    className: 'student',
  },
  {
    title: 'Teacher portal',
    description: 'Manage course content, assignments, and student submissions.',
    role: 'teacher',
    action: 'Teacher sign in',
    icon: BookOpenCheck,
    className: 'teacher',
  },
] as const

function BrandHeader() {
  return (
    <div className="brand-header">
      <img className="brand-logo" src={logoUrl} alt="Innovexa Technologies logo" />
      <div>
        <p className="brand-name">INNOVEXA.LMS</p>
        <p className="brand-caption">Innovexa Technologies</p>
      </div>
    </div>
  )
}

function PortalLanding() {
  return (
    <main className="app-shell min-h-screen">
      <aside className="brand-panel">
        <BrandHeader />

        <div className="brand-content">
          <span className="eyebrow">
            <span className="eyebrow-dot" />
            Learn. Grow. Innovate.
          </span>
          <h1>
            Build skills.
            <br />
            Shape what&apos;s <span>next.</span>
          </h1>
          <p className="brand-description">
            A focused learning space for the people creating tomorrow&apos;s
            technology. Start learning, teaching, or managing your institute.
          </p>

          <ul className="brand-points">
            <li>
              <span className="point-icon">
                <Code2 size={15} />
              </span>
              Practical app development learning
            </li>
            <li>
              <span className="point-icon">
                <UsersRound size={15} />
              </span>
              One connected learning community
            </li>
            <li>
              <span className="point-icon">
                <ShieldCheck size={15} />
              </span>
              Dedicated access for every role
            </li>
          </ul>
        </div>

        <div className="brand-footer">
          <span>INNOVEXA.LMS</span>
          <span className="brand-footer-mark">
            <Sparkles size={13} />
            Learn. Grow. Innovate.
          </span>
        </div>
      </aside>

      <section className="portal-panel">
        <div className="portal-content">
          <div className="mobile-brand">
            <img className="brand-logo" src={logoUrl} alt="Innovexa Technologies logo" />
            <div>
              <p className="brand-name">INNOVEXA.LMS</p>
              <p className="brand-caption">Learn. Grow. Innovate.</p>
            </div>
          </div>

          <header className="portal-heading">
            <span className="eyebrow">
              <span className="eyebrow-dot" />
              Welcome to your learning space
            </span>
            <h2>Choose your portal</h2>
            <p>Select the space that matches your role to continue.</p>
          </header>

          <div className="portal-grid">
            <Link className="portal-card portal-card-admin" to="/login/admin">
              <span className="portal-icon portal-icon-admin">
                <ShieldCheck size={22} />
              </span>
              <div className="portal-card-copy">
                <h3>Admin portal</h3>
                <p>Manage your institute and learning programs.</p>
              </div>
              <span className="portal-card-action">
                <span>Admin sign in</span>
                <ArrowRight size={16} />
              </span>
            </Link>

            {portals.map(({ title, description, role, action, icon: Icon, className }) => (
              <article className="portal-card" key={role}>
                <span className={`portal-icon portal-icon-${className}`}>
                  <Icon size={21} />
                </span>
                <h3>{title}</h3>
                <p>{description}</p>
                <Link className="portal-card-action" to={`/login/${role}`}>
                  <span>{action}</span>
                  <ArrowRight size={16} />
                </Link>
              </article>
            ))}
          </div>

          <p className="signup-note">
            New to Innovexa?{' '}
            <Link className="form-link" to="/signup/student">
              Create a student account
            </Link>{' '}
            or{' '}
            <Link className="form-link" to="/signup/teacher">
              register as a teacher
            </Link>
            .
          </p>
          <p className="signup-note" style={{ marginTop: 7 }}>
            Admin accounts are created securely by the institute.
          </p>
        </div>
      </section>
    </main>
  )
}

export default PortalLanding
