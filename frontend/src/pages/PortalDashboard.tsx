import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import {
  Activity,
  AlertCircle,
  AlignLeft,
  ArrowDownToLine,
  ArrowRight,
  Award,
  Bell,
  BookOpen,
  BookOpenCheck,
  CalendarDays,
  Check,
  ChevronDown,
  ClipboardCheck,
  ClipboardList,
  Code2,
  FileText,
  FolderKanban,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  NotebookTabs,
  Pencil,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Link, Navigate, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import {
  supabase,
  type PortalRole,
  type UserProfile,
} from '../lib/supabase'
import logoUrl from '../../../assets/logo.jpg'
import logoDataUrl from '../../../assets/logo.jpg?inline'
import { StudentQuizPanel, TeacherQuizPanel } from './QuizWorkflows'
import { AnnouncementModule } from './AnnouncementModule'
import { CertificateModule } from './CertificateModule'
import { loadUnreadAnnouncementCount } from '../services/announcementService'
import {
  AdminOperationsModule,
  type AdminOperationsSection,
} from './AdminOperationsModule'
import { loadAdminUnreadNotificationCount } from '../services/adminOperationsService'
import { loadUnreadNotificationCount as loadRecipientUnreadNotificationCount } from '../services/learningWorkflowService'
import {
  AssessmentModule,
  type AssessmentSection,
} from './AssessmentModule'
import {
  LearningWorkflowModule,
  type LearningWorkflowSection,
} from './LearningWorkflowModule'
import { CodingExerciseModule } from './CodingExerciseModule'

interface NavItem {
  id: string
  label: string
  icon: LucideIcon
}

type Row = Record<string, unknown>
type Category = { id: string; name: string }
type CourseChoice = {
  id: string
  title: string
  category_id: string
  status: string
  teacher_id: string | null
}
type TeacherChoice = { id: string; full_name: string; email: string; unique_code: string | null }
type Metric = { label: string; value: number | null; icon: LucideIcon; tone: string }

const navigation: Record<PortalRole, NavItem[]> = {
  admin: [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'students', label: 'Students', icon: GraduationCap },
    { id: 'teachers', label: 'Teachers', icon: Users },
    { id: 'courses', label: 'Courses', icon: BookOpen },
    { id: 'enrollments', label: 'Course Enrollments', icon: ClipboardCheck },
    { id: 'lessons-modules', label: 'Lessons & Modules', icon: NotebookTabs },
    { id: 'assignments', label: 'Assignments', icon: ClipboardList },
    { id: 'projects', label: 'Projects', icon: FolderKanban },
    { id: 'quizzes', label: 'Quizzes', icon: FileText },
    { id: 'tests', label: 'Tests', icon: FileText },
    { id: 'results', label: 'Results', icon: Activity },
    { id: 'certificates', label: 'Certificates', icon: Award },
    { id: 'announcements', label: 'Announcements', icon: Bell },
    { id: 'calendar', label: 'Calendar', icon: CalendarDays },
    { id: 'notifications', label: 'Notifications', icon: Bell },
    { id: 'settings', label: 'Settings', icon: Settings },
  ],
  teacher: [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'my-courses', label: 'My Courses', icon: BookOpen },
    { id: 'video-lectures', label: 'Video Lectures', icon: Video },
    { id: 'coding-lessons', label: 'Coding Lessons', icon: Code2 },
    { id: 'study-materials', label: 'Study Materials', icon: NotebookTabs },
    { id: 'assignments', label: 'Assignments', icon: ClipboardList },
    { id: 'projects', label: 'Projects', icon: FolderKanban },
    { id: 'coding-exercises', label: 'Coding Exercises', icon: Code2 },
    { id: 'student-submissions', label: 'Student Submissions', icon: ArrowDownToLine },
    { id: 'quizzes', label: 'Quizzes', icon: FileText },
    { id: 'tests', label: 'Tests', icon: FileText },
    { id: 'results', label: 'Results', icon: Activity },
    { id: 'student-progress', label: 'Student Progress', icon: Activity },
    { id: 'announcements', label: 'Announcements', icon: Bell },
    { id: 'calendar', label: 'Calendar', icon: CalendarDays },
    { id: 'notifications', label: 'Notifications', icon: Bell },
    { id: 'profile', label: 'Profile', icon: Settings },
  ],
  student: [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'my-courses', label: 'My Courses', icon: BookOpen },
    { id: 'course-catalog', label: 'Course Catalog', icon: BookOpenCheck },
    { id: 'video-lectures', label: 'Video Lectures', icon: Video },
    { id: 'coding-classroom', label: 'Coding Classroom', icon: Code2 },
    { id: 'programming-notes', label: 'Programming Notes', icon: NotebookTabs },
    { id: 'assignments', label: 'Assignments', icon: ClipboardList },
    { id: 'coding-exercises', label: 'Coding Exercises', icon: Code2 },
    { id: 'projects', label: 'Projects', icon: FolderKanban },
    { id: 'quizzes', label: 'Quizzes', icon: FileText },
    { id: 'tests', label: 'Tests', icon: FileText },
    { id: 'results', label: 'Results', icon: Activity },
    { id: 'course-progress', label: 'Course Progress', icon: Activity },
    { id: 'certificates', label: 'Certificates', icon: Award },
    { id: 'announcements', label: 'Announcements', icon: Bell },
    { id: 'calendar', label: 'Calendar', icon: CalendarDays },
    { id: 'notifications', label: 'Notifications', icon: Bell },
    { id: 'my-profile', label: 'My Profile', icon: Settings },
  ],
}

const courseScopedSections = new Set([
  'video-lectures',
  'coding-lessons',
  'coding-classroom',
  'programming-notes',
  'study-materials',
  'coding-exercises',
  'assignments',
  'projects',
  'my-projects',
  'submit-projects',
  'student-submissions',
  'quizzes-exams',
  'quizzes-tests',
  'results-gradebook',
  'my-results',
  'certificates',
])

const assessmentSections = new Set<AssessmentSection>([
  'assignments',
  'projects',
  'quizzes',
  'tests',
  'results',
])

function isAssessmentSection(section: string): section is AssessmentSection {
  return assessmentSections.has(section as AssessmentSection)
}

function isAdminOperationsSection(section: string): section is AdminOperationsSection {
  return section === 'calendar' || section === 'notifications' || section === 'settings'
}

function isLearningWorkflowSection(
  role: PortalRole,
  section: string,
): section is LearningWorkflowSection {
  if (role === 'student') {
    return section === 'calendar'
      || section === 'notifications'
      || section === 'course-progress'
  }
  if (role === 'teacher') {
    return section === 'calendar'
      || section === 'notifications'
      || section === 'student-progress'
  }
  return false
}

function isRow(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function rowsFrom(value: unknown): Row[] {
  return Array.isArray(value) ? value.filter(isRow) : []
}

function displayCell(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (typeof value === 'number') return String(value)
  if (typeof value === 'string') {
    if (/^\d{4}-\d{2}-\d{2}T/.test(value)) {
      return new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(value))
    }
    return value
  }
  if (Array.isArray(value)) return value.length ? `${value.length} file(s)` : '—'
  if (isRow(value)) {
    const preferred = value.title ?? value.full_name ?? value.name ?? value.status
    if (typeof preferred !== 'string') return '—'
    return typeof value.unique_code === 'string'
      ? `${preferred} · ${value.unique_code}`
      : preferred
  }
  return '—'
}

function localDateInputValue(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function formatDateValue(value: unknown) {
  if (typeof value !== 'string') return displayCell(value)
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T12:00:00`)
    : new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(parsed)
}

function courseIdForRow(row: Row): string {
  if (typeof row.course_id === 'string') return row.course_id
  for (const key of ['project', 'assignment', 'module']) {
    const relation = row[key]
    if (isRow(relation) && typeof relation.course_id === 'string') {
      return relation.course_id
    }
  }
  return ''
}

function filterCourseRows(
  data: Row[],
  categoryId: string,
  courseId: string,
  courses: CourseChoice[],
) {
  let filtered = data
  if (courseId !== 'all') filtered = filtered.filter((row) => courseIdForRow(row) === courseId)
  if (categoryId !== 'all') {
    const allowedIds = new Set(
      courses.filter((course) => course.category_id === categoryId).map((course) => course.id),
    )
    filtered = filtered.filter((row) => allowedIds.has(courseIdForRow(row)))
  }
  return filtered
}

function roleHome(role: PortalRole) {
  return `/dashboard/${role}`
}

function sectionDescription(role: PortalRole, section: string) {
  if (section === 'students') return 'Review student applications and manage learner access.'
  if (section === 'teachers') return 'Review teacher applications and manage teaching access.'
  if (section === 'courses' || section === 'my-courses' || section === 'course-catalog') {
    return role === 'teacher'
      ? 'Explore the courses assigned to you and manage their learning content.'
      : role === 'student'
        ? section === 'course-catalog'
          ? 'Browse published programs and request enrollment with your existing account.'
          : 'Continue learning in your approved course enrollments.'
        : 'Build your training catalog, assign instructors, and publish courses.'
  }
  if (section === 'enrollments') return 'Review requests for access to published courses.'
  if (section === 'lessons-modules') return 'Review the structured lessons and modules across your courses.'
  if (section === 'video-lectures') return role === 'teacher'
    ? 'Publish and organize video lessons for your assigned courses.'
    : 'Watch course video lessons and continue at your own pace.'
  if (section === 'coding-lessons' || section === 'coding-classroom') {
    return role === 'teacher'
      ? 'Create practical programming lessons for your assigned courses.'
      : 'Practice programming with lessons from your enrolled courses.'
  }
  if (section === 'study-materials' || section === 'programming-notes') {
    return role === 'teacher'
      ? 'Share course notes and downloadable learning materials.'
      : 'Find and download notes and resources for your courses.'
  }
  if (section === 'assignments') return role === 'teacher'
    ? 'Create course assignments and review learner progress.'
    : role === 'admin'
      ? 'Review assignment activity across the institute.'
      : 'See your coursework, deadlines, submissions, and feedback.'
  if (section === 'projects' || section === 'my-projects' || section === 'submit-projects') {
    return role === 'teacher'
      ? 'Create practical projects and evaluate submitted work.'
      : role === 'admin'
        ? 'Review project activity across the institute.'
        : 'Build practical projects and submit your work for review.'
  }
  if (section === 'coding-exercises') return role === 'teacher'
    ? 'Create exercises, review student code, and record marks and feedback.'
    : 'Edit coding solutions, save drafts, and submit your work for review.'
  if (section === 'student-submissions') return 'Review submitted work and provide clear, timely feedback.'
  if (section.startsWith('quizzes') || section === 'quizzes-exams') {
    return role === 'teacher'
      ? 'Create assessments and review learner results.'
      : role === 'admin'
        ? 'Review assessment activity across the institute.'
        : 'Attempt available assessments and review your results.'
  }
  if (section.includes('results') || section === 'my-results') {
    return role === 'student'
      ? 'Review your marks, grades, and instructor feedback by course.'
      : 'Review course results and learner performance records.'
  }
  if (section === 'certificates') return role === 'admin'
    ? 'Issue verified completion certificates and manage the certificate register.'
    : 'View, download, and verify your earned course certificates.'
  if (section === 'announcements') return role === 'student'
    ? 'Stay up to date with institute and course announcements.'
    : 'Share important updates with the right learning community.'
  if (section === 'settings') return 'Manage institute configuration and platform preferences.'
  if (section === 'calendar') return role === 'admin'
    ? 'Manage institute events and review course assessment deadlines.'
    : 'View institute events and deadlines for your courses.'
  if (section === 'notifications') return role === 'admin'
    ? 'Send account notifications and monitor delivery and read status.'
    : 'Read account notifications and follow related portal links.'
  if (section === 'profile' || section === 'my-profile') return 'Keep your account details accurate and up to date.'
  if (section === 'course-progress') {
    return 'Track published lessons completed and assessments submitted in each enrolled course.'
  }
  if (section === 'student-progress') {
    return 'Review course completion, submissions awaiting review, and graded averages.'
  }
  return 'Work with live records available to your account.'
}

function sectionEmptyState(role: PortalRole, section: string, selectedStatus = 'all') {
  if (section === 'students' || section === 'teachers') {
    const account = section === 'students' ? 'student' : 'teacher'
    const statusLabel = selectedStatus === 'all' ? '' : `${selectedStatus} `
    return {
      title: `No ${statusLabel}${account} accounts`,
      description: selectedStatus === 'pending'
        ? `New ${account} registration requests will appear here for review.`
        : `Accounts matching this filter will appear here.`,
    }
  }
  const copy: Record<string, { title: string; description: string }> = {
    'my-courses': {
      title: role === 'teacher' ? 'No courses assigned yet' : 'No enrolled courses yet',
      description: role === 'teacher'
        ? 'Courses assigned by an administrator will appear here.'
        : 'Approved course enrollments will appear here.',
    },
    'course-catalog': {
      title: 'No published courses yet',
      description: 'Published courses will appear here when they are available to students.',
    },
    courses: {
      title: 'Your course catalog is ready to grow',
      description: 'Create a course, choose its category, and assign an instructor to get started.',
    },
    enrollments: {
      title: 'No enrollment requests yet',
      description: 'Student requests to join published courses will appear here.',
    },
    'lessons-modules': {
      title: 'No learning modules yet',
      description: 'Course modules and lessons will appear here as instructors publish them.',
    },
    'video-lectures': {
      title: role === 'teacher' ? 'No video lessons yet' : 'No video lessons available',
      description: role === 'teacher'
        ? 'Publish a video lesson above to make it available to your learners.'
        : 'Video lessons for your enrolled courses will appear here.',
    },
    'coding-lessons': {
      title: role === 'teacher' ? 'No coding lessons yet' : 'No coding lessons available',
      description: role === 'teacher'
        ? 'Publish a coding lesson above to build your classroom.'
        : 'Coding lessons for your enrolled courses will appear here.',
    },
    'coding-classroom': {
      title: 'Your coding classroom is ready',
      description: 'Lessons published for your enrolled courses will appear here.',
    },
    'programming-notes': {
      title: 'No programming notes yet',
      description: 'Notes and learning resources from your courses will appear here.',
    },
    'study-materials': {
      title: role === 'teacher' ? 'No study materials yet' : 'No study materials available',
      description: role === 'teacher'
        ? 'Share course notes and resources with your learners.'
        : 'Course notes and resources will appear here when published.',
    },
    'coding-exercises': {
      title: role === 'teacher' ? 'No coding exercises yet' : 'No coding exercises available',
      description: role === 'teacher'
        ? 'Publish an exercise for an assigned course to get started.'
        : 'Exercises for your enrolled courses will appear here.',
    },
    assignments: {
      title: role === 'teacher' ? 'Ready to create your first assignment?' : 'No assignments to show',
      description: role === 'teacher'
        ? 'Use the assignment form above to add work to an assigned course.'
        : 'Assignments for your courses will appear here when they are published.',
    },
    projects: {
      title: role === 'teacher' ? 'Ready to create your first project?' : 'No projects to show',
      description: role === 'teacher'
        ? 'Use the project form above to give learners practical work.'
        : 'Course projects will appear here when they are published.',
    },
    'quizzes-exams': {
      title: role === 'teacher' ? 'No assessments created yet' : 'No assessments available',
      description: role === 'teacher'
        ? 'Create a quiz for one of your assigned courses to begin.'
        : 'Published assessments for your enrolled courses will appear here.',
    },
    'quizzes-tests': {
      title: 'No quizzes created yet',
      description: 'Create an assessment for an assigned course to begin.',
    },
    'results-gradebook': {
      title: 'No results to review',
      description: 'Course marks and feedback will appear here as work is evaluated.',
    },
    'my-results': {
      title: 'Your results will appear here',
      description: 'Marks and instructor feedback are shown after your work is evaluated.',
    },
    'course-progress': {
      title: 'Your course progress will appear here',
      description: 'Progress is based on lessons completed in your enrolled courses.',
    },
    'student-submissions': {
      title: 'No submissions to review',
      description: 'Learner assignment and project submissions will appear here.',
    },
    certificates: {
      title: role === 'admin' ? 'No certificates issued yet' : 'No certificates yet',
      description: role === 'admin'
        ? 'Issue a certificate after confirming a learner has completed the course.'
        : 'Certificates issued by the institute will appear here.',
    },
    announcements: {
      title: 'No announcements yet',
      description: 'Published updates for your institute or courses will appear here.',
    },
    settings: {
      title: 'No institute settings configured',
      description: 'Institute settings will appear here when they are configured.',
    },
    profile: {
      title: 'Profile details unavailable',
      description: 'Refresh this page to load your account information.',
    },
    'my-profile': {
      title: 'Profile details unavailable',
      description: 'Refresh this page to load your account information.',
    },
  }
  return copy[section] ?? {
    title: 'Nothing here yet',
    description: 'New records will appear here when they are available to your account.',
  }
}

function PortalDashboard() {
  const { profile } = useAuth()
  if (!profile || !supabase) return <Navigate to="/" replace />
  return <DashboardContent profile={profile} />
}

function DashboardContent({ profile }: { profile: UserProfile }) {
  const { signOut } = useAuth()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [logoutConfirmationOpen, setLogoutConfirmationOpen] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const [rows, setRows] = useState<Row[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [courses, setCourses] = useState<CourseChoice[]>([])
  const [teachers, setTeachers] = useState<TeacherChoice[]>([])
  const [metrics, setMetrics] = useState<Metric[]>([])
  const [selectedCategory, setSelectedCategory] = useState('all')
  const [selectedCourse, setSelectedCourse] = useState('all')
  const [selectedStatus, setSelectedStatus] = useState('pending')
  const [recordSearch, setRecordSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [rejectionDrafts, setRejectionDrafts] = useState<Record<string, string>>({})
  const [courseFormOpen, setCourseFormOpen] = useState(false)
  const [userFormOpen, setUserFormOpen] = useState(false)
  const [managedUserName, setManagedUserName] = useState('')
  const [managedUserEmail, setManagedUserEmail] = useState('')
  const [managedUserPassword, setManagedUserPassword] = useState('')
  const [courseTitle, setCourseTitle] = useState('')
  const [courseDescription, setCourseDescription] = useState('')
  const [courseCategory, setCourseCategory] = useState('')
  const [courseDurationHours, setCourseDurationHours] = useState('')
  const [courseStatus, setCourseStatus] = useState<'draft' | 'published' | 'archived'>('draft')
  const [courseEditTarget, setCourseEditTarget] = useState<Row | null>(null)
  const [newCategoryName, setNewCategoryName] = useState('')
  const [enrollmentStatus, setEnrollmentStatus] = useState<Record<string, string>>({})
  const [userDeleteTarget, setUserDeleteTarget] = useState<Row | null>(null)
  const [userDeleteError, setUserDeleteError] = useState('')
  const [deletingUser, setDeletingUser] = useState(false)
  const [announcementUnreadCount, setAnnouncementUnreadCount] = useState(0)
  const [adminNotificationUnreadCount, setAdminNotificationUnreadCount] = useState(0)
  const [recipientNotificationUnreadCount, setRecipientNotificationUnreadCount] = useState(0)

  const role = profile.role
  const items = navigation[role]
  const dashboardBase = roleHome(role)
  const section = pathname.replace(`${dashboardBase}/`, '').split('/')[0] || 'dashboard'
  const activeItem =
    items.find((item) => item.id === section) ??
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard }

  const refreshAnnouncementUnreadCount = useCallback(async () => {
    if (!profile.id) return
    try {
      setAnnouncementUnreadCount(await loadUnreadAnnouncementCount(profile.id))
    } catch {
      setAnnouncementUnreadCount(0)
    }
  }, [profile.id])

  useEffect(() => {
    let active = true
    void loadUnreadAnnouncementCount(profile.id)
      .then((count) => {
        if (active) setAnnouncementUnreadCount(count)
      })
      .catch(() => {
        if (active) setAnnouncementUnreadCount(0)
      })
    return () => {
      active = false
    }
  }, [profile.id])

  const refreshAdminNotificationUnreadCount = useCallback(async () => {
    if (role !== 'admin') return
    try {
      setAdminNotificationUnreadCount(await loadAdminUnreadNotificationCount())
    } catch (countError) {
      setError(
        countError instanceof Error
          ? countError.message
          : 'Could not load notification read status.',
      )
    }
  }, [role])

  useEffect(() => {
    if (role === 'admin') {
      void Promise.resolve().then(refreshAdminNotificationUnreadCount)
    }
  }, [refreshAdminNotificationUnreadCount, role])

  const refreshRecipientNotificationUnreadCount = useCallback(async () => {
    if (role === 'admin') return
    try {
      setRecipientNotificationUnreadCount(
        await loadRecipientUnreadNotificationCount(profile.id),
      )
    } catch (countError) {
      setError(
        countError instanceof Error
          ? countError.message
          : 'Could not load notification read status.',
      )
    }
  }, [profile.id, role])

  useEffect(() => {
    if (role !== 'admin') {
      void Promise.resolve().then(refreshRecipientNotificationUnreadCount)
    }
  }, [refreshRecipientNotificationUnreadCount, role])

  const filteredCourses = useMemo(
    () =>
      selectedCategory === 'all'
        ? courses
        : courses.filter((course) => course.category_id === selectedCategory),
    [courses, selectedCategory],
  )

  const loadScopeOptions = useCallback(async () => {
    if (!supabase) return
    const [categoryResult, courseResult, teacherResult] = await Promise.all([
      supabase.from('course_categories').select('id, name').order('name'),
      supabase
        .from('courses')
        .select('id, title, category_id, status, teacher_id')
        .order('title'),
      profile.role === 'admin'
        ? supabase
            .from('profiles')
            .select('id, full_name, email, unique_code')
            .eq('role', 'teacher')
            .eq('approval_status', 'approved')
            .order('full_name')
        : Promise.resolve({ data: [], error: null }),
    ])

    if (categoryResult.error) throw categoryResult.error
    if (courseResult.error) throw courseResult.error
    if (teacherResult.error) throw teacherResult.error

    const nextCategories = rowsFrom(categoryResult.data).flatMap((row) =>
        typeof row.id === 'string' && typeof row.name === 'string'
          ? [{ id: row.id, name: row.name }]
          : [],
      )
    const nextCourses = rowsFrom(courseResult.data).flatMap((row) =>
        typeof row.id === 'string' &&
        typeof row.title === 'string' &&
        typeof row.category_id === 'string' &&
        typeof row.status === 'string' &&
        (typeof row.teacher_id === 'string' || row.teacher_id === null)
          ? [{
              id: row.id,
              title: row.title,
              category_id: row.category_id,
              status: row.status,
              teacher_id: row.teacher_id,
            }]
          : [],
      )
    setCategories((previous) =>
      previous.length === nextCategories.length &&
      previous.every((item, index) =>
        item.id === nextCategories[index]?.id &&
        item.name === nextCategories[index]?.name,
      )
        ? previous
        : nextCategories,
    )
    setCourses((previous) =>
      previous.length === nextCourses.length &&
      previous.every((item, index) => {
        const next = nextCourses[index]
        return (
          item.id === next?.id &&
          item.title === next.title &&
          item.category_id === next.category_id &&
          item.status === next.status &&
          item.teacher_id === next.teacher_id
        )
      })
        ? previous
        : nextCourses,
    )
    setTeachers(
      rowsFrom(teacherResult.data).flatMap((row) =>
        typeof row.id === 'string' &&
        typeof row.full_name === 'string' &&
        typeof row.email === 'string' &&
        (typeof row.unique_code === 'string' || row.unique_code === null)
          ? [{
              id: row.id,
              full_name: row.full_name,
              email: row.email,
              unique_code: row.unique_code,
            }]
          : [],
      ),
    )
  }, [profile.role])

  const loadMetrics = useCallback(async (currentProfile: UserProfile) => {
    if (!supabase) return
    const count = async (
      query: PromiseLike<{
        count: number | null
        error: { message: string } | null
      }>,
    ): Promise<number> => {
      const { count: total, error: countError } = await query
      if (countError) throw countError
      return total ?? 0
    }

    let nextMetrics: Metric[]
    if (currentProfile.role === 'admin') {
      const [studentCount, teacherCount, courseCount, pendingCount] =
        await Promise.all([
          count(
            supabase
              .from('profiles')
              .select('id', { count: 'exact', head: true })
              .eq('role', 'student')
              .eq('approval_status', 'approved'),
          ),
          count(
            supabase
              .from('profiles')
              .select('id', { count: 'exact', head: true })
              .eq('role', 'teacher')
              .eq('approval_status', 'approved'),
          ),
          count(
            supabase
              .from('courses')
              .select('id', { count: 'exact', head: true })
              .eq('status', 'published'),
          ),
          count(
            supabase
              .from('profiles')
              .select('id', { count: 'exact', head: true })
              .eq('approval_status', 'pending'),
          ),
        ])
      nextMetrics = [
        { label: 'Approved students', value: studentCount, icon: GraduationCap, tone: 'blue' },
        { label: 'Approved teachers', value: teacherCount, icon: Users, tone: 'teal' },
        { label: 'Published courses', value: courseCount, icon: BookOpen, tone: 'violet' },
        { label: 'Pending approvals', value: pendingCount, icon: ShieldCheck, tone: 'amber' },
      ]
    } else if (currentProfile.role === 'teacher') {
      const [courseCount, assignmentCount, submissionCount] = await Promise.all([
        count(
          supabase
            .from('courses')
            .select('id', { count: 'exact', head: true })
            .eq('teacher_id', currentProfile.id),
        ),
        count(supabase.from('assignments').select('id', { count: 'exact', head: true })),
        count(
          supabase
            .from('submissions')
            .select('id', { count: 'exact', head: true })
            .in('status', ['submitted', 'late']),
        ),
      ])
      nextMetrics = [
        { label: 'Assigned courses', value: courseCount, icon: BookOpen, tone: 'blue' },
        { label: 'Course assignments', value: assignmentCount, icon: ClipboardList, tone: 'teal' },
        { label: 'To review', value: submissionCount, icon: ArrowDownToLine, tone: 'amber' },
      ]
    } else {
      const [courseCount, assignmentCount, quizCount] = await Promise.all([
        count(
          supabase
            .from('enrollments')
            .select('id', { count: 'exact', head: true })
            .eq('student_id', currentProfile.id)
            .eq('status', 'approved'),
        ),
        count(supabase.from('assignments').select('id', { count: 'exact', head: true })),
        count(supabase.from('quizzes').select('id', { count: 'exact', head: true })),
      ])
      nextMetrics = [
        { label: 'Enrolled courses', value: courseCount, icon: BookOpen, tone: 'blue' },
        { label: 'Available assignments', value: assignmentCount, icon: ClipboardList, tone: 'teal' },
        { label: 'Available quizzes', value: quizCount, icon: FileText, tone: 'violet' },
      ]
    }
    setMetrics(nextMetrics)
  }, [])

  const loadSectionRows = useCallback(async () => {
    if (!supabase) return
    setRows([])
    if (role === 'admin' && isAdminOperationsSection(section)) return
    if (
      isLearningWorkflowSection(role, section)
      || (section === 'coding-exercises' && (role === 'student' || role === 'teacher'))
    ) return

    let result:
      | { data: unknown; error: { message: string } | null }
      | undefined
    if (section === 'students' || section === 'teachers') {
      result = await supabase
        .from('profiles')
        .select('id, full_name, email, role, approval_status, unique_code, rejection_reason, created_at')
        .eq('role', section === 'students' ? 'student' : 'teacher')
        .order('created_at', { ascending: false })
    } else if (section === 'courses' || section === 'my-courses' || section === 'course-catalog') {
      if (role === 'teacher') {
        result = await supabase
          .from('courses')
          .select('id, title, status, duration_hours, category_id, teacher_id, category:course_categories(name)')
          .eq('teacher_id', profile.id)
          .order('title')
      } else if (role === 'student') {
        const mine = await supabase
          .from('enrollments')
          .select('course_id, status')
          .eq('student_id', profile.id)
        if (mine.error) throw mine.error
        const myEnrollments = rowsFrom(mine.data)
        const statusByCourse = Object.fromEntries(
          myEnrollments.flatMap((enrollment) =>
            typeof enrollment.course_id === 'string' && typeof enrollment.status === 'string'
              ? [[enrollment.course_id, enrollment.status]]
              : [],
          ),
        )
        setEnrollmentStatus(statusByCourse)
        if (section === 'my-courses') {
          const approvedCourseIds = myEnrollments
            .filter((enrollment) => enrollment.status === 'approved')
            .flatMap((enrollment) =>
              typeof enrollment.course_id === 'string' ? [enrollment.course_id] : [],
            )
          if (!approvedCourseIds.length) {
            setRows([])
            return
          }
          const enrolled = await supabase
            .from('courses')
            .select('id, title, status, duration_hours, category_id, teacher_id, category:course_categories(name)')
            .in('id', approvedCourseIds)
            .order('title')
          if (enrolled.error) throw enrolled.error
          setRows(rowsFrom(enrolled.data))
          return
        }
        const available = await supabase
          .from('courses')
          .select('id, title, status, duration_hours, category_id, teacher_id, category:course_categories(name)')
          .eq('status', 'published')
          .order('title')
        if (available.error) throw available.error
        setRows(rowsFrom(available.data))
        return
      } else {
        result = await supabase
          .from('courses')
          .select('id, title, slug, description, thumbnail_path, status, duration_hours, category_id, teacher_id, category:course_categories(name), teacher:profiles!courses_teacher_id_fkey(full_name,unique_code)')
          .order('created_at', { ascending: false })
      }
    } else if (section === 'enrollments') {
      result = await supabase
        .from('enrollments')
        .select('id, course_id, student_id, status, requested_at, student:profiles!enrollments_student_id_fkey(full_name,email,unique_code), course:courses(title)')
        .order('requested_at', { ascending: false })
    } else if (section === 'lessons-modules') {
      result = await supabase
        .from('modules')
        .select('id, title, description, position, is_published, course_id, course:courses(title)')
        .order('position')
    } else if (section === 'video-lectures' || section === 'coding-lessons' ||
               section === 'coding-classroom' || section === 'programming-notes' ||
               section === 'study-materials' || section === 'coding-exercises') {
      let query = supabase
        .from('lessons')
        .select('id, title, description, content, lesson_type, video_url, material_path, source_code_path, duration_minutes, position, is_published, module:modules!inner(course_id, course:courses(title))')
        .order('position')
      if (section === 'video-lectures') query = query.eq('lesson_type', 'video')
      if (section === 'coding-lessons' || section === 'coding-classroom') {
        query = query.eq('lesson_type', 'coding')
      }
      if (section === 'programming-notes' || section === 'study-materials') {
        query = query.in('lesson_type', ['reading', 'resource'])
      }
      result = await query
    } else if (section === 'assignments') {
      result = await supabase
        .from('assignments')
        .select('id, title, description, instructions_path, status, due_at, total_marks, course_id, course:courses(title)')
        .order('due_at')
      if (role === 'student' && !result.error) {
        const assignments = rowsFrom(result.data)
        const ids = assignments.flatMap((row) => typeof row.id === 'string' ? [row.id] : [])
        const submissions = ids.length
          ? await supabase
              .from('submissions')
                .select('id, assignment_id, status, submitted_at, score, feedback, file_paths')
              .eq('student_id', profile.id)
              .in('assignment_id', ids)
          : { data: [], error: null }
        if (submissions.error) throw submissions.error
        const byAssignment = new Map(
          rowsFrom(submissions.data).map((submission) => [submission.assignment_id, submission]),
        )
        setRows(filterCourseRows(
          assignments.map((assignment) => ({
            ...assignment,
            submission: byAssignment.get(assignment.id) ?? null,
          })),
          selectedCategory,
          selectedCourse,
          courses,
        ))
        return
      }
    } else if (section === 'projects' || section === 'my-projects') {
      result = await supabase
        .from('projects')
        .select('id, title, description, instructions_path, status, due_at, total_marks, course_id, course:courses(title)')
        .order('due_at')
      if (role === 'student' && !result.error) {
        const projects = rowsFrom(result.data)
        const ids = projects.flatMap((row) => typeof row.id === 'string' ? [row.id] : [])
        const submissions = ids.length
          ? await supabase
              .from('project_submissions')
              .select('id, project_id, status, submitted_at, score, feedback')
              .eq('student_id', profile.id)
              .in('project_id', ids)
          : { data: [], error: null }
        if (submissions.error) throw submissions.error
        const byProject = new Map(
          rowsFrom(submissions.data).map((submission) => [submission.project_id, submission]),
        )
        setRows(filterCourseRows(
          projects.map((project) => ({
            ...project,
            submission: byProject.get(project.id) ?? null,
          })),
          selectedCategory,
          selectedCourse,
          courses,
        ))
        return
      }
    } else if (section === 'submit-projects') {
      result = await supabase
        .from('project_submissions')
        .select('id, status, submitted_at, score, feedback, project:projects(title,course_id,course:courses(title))')
        .eq('student_id', profile.id)
        .order('submitted_at', { ascending: false })
    } else if (section === 'student-submissions') {
      const assignmentSubmissions = await supabase
        .from('submissions')
        .select('id, student_id, status, submitted_at, score, feedback, file_paths, text_response, assignment:assignments(title,total_marks,course_id,course:courses(title)), student:profiles!submissions_student_id_fkey(full_name,email,unique_code)')
        .in('status', ['submitted', 'late', 'returned'])
        .order('submitted_at', { ascending: false })
      if (assignmentSubmissions.error) throw assignmentSubmissions.error
      const projectSubmissions = await supabase
        .from('project_submissions')
        .select('id, student_id, status, submitted_at, score, feedback, file_paths, description, project:projects(title,total_marks,course_id,course:courses(title)), student:profiles!project_submissions_student_id_fkey(full_name,email,unique_code)')
        .in('status', ['submitted', 'late', 'returned'])
        .order('submitted_at', { ascending: false })
      if (projectSubmissions.error) throw projectSubmissions.error
      const nextSubmissionRows: Row[] = [
        ...rowsFrom(assignmentSubmissions.data).map((row) => ({ ...row, submission_type: 'assignment' })),
        ...rowsFrom(projectSubmissions.data).map((row) => ({ ...row, submission_type: 'project' })),
      ]
      nextSubmissionRows.sort((left, right) => {
        const leftDate = typeof left.submitted_at === 'string' ? left.submitted_at : ''
        const rightDate = typeof right.submitted_at === 'string' ? right.submitted_at : ''
        return rightDate.localeCompare(leftDate)
      })
      setRows(filterCourseRows(nextSubmissionRows, selectedCategory, selectedCourse, courses))
      return
    } else if (section === 'quizzes-exams' || section === 'quizzes-tests') {
      result = await supabase
        .from('quizzes')
        .select('id, title, description, status, time_limit_minutes, total_marks, passing_marks, opens_at, closes_at, course_id, course:courses(title)')
        .order('created_at', { ascending: false })
      if (role === 'student' && !result.error) {
        const quizzes = rowsFrom(result.data)
        const ids = quizzes.flatMap((row) => typeof row.id === 'string' ? [row.id] : [])
        const attempts = ids.length
          ? await supabase
              .from('quiz_attempts')
              .select('id, quiz_id, status, auto_score, manual_score, submitted_at, feedback')
              .eq('student_id', profile.id)
              .in('quiz_id', ids)
              .order('submitted_at', { ascending: false })
          : { data: [], error: null }
        if (attempts.error) throw attempts.error
        const byQuiz = new Map<string, Row[]>()
        for (const attempt of rowsFrom(attempts.data)) {
          if (typeof attempt.quiz_id !== 'string') continue
          byQuiz.set(attempt.quiz_id, [...(byQuiz.get(attempt.quiz_id) ?? []), attempt])
        }
        setRows(filterCourseRows(
          quizzes.map((quiz) => ({
            ...quiz,
            attempts: byQuiz.get(String(quiz.id)) ?? [],
          })),
          selectedCategory,
          selectedCourse,
          courses,
        ))
        return
      }
    } else if (section === 'results-gradebook' || section === 'my-results') {
      result = await supabase
        .from('results')
        .select('id, student_id, course_id, assignment_marks, project_marks, quiz_marks, exam_marks, total_marks, maximum_marks, percentage, grade, feedback, course:courses(title), student:profiles!results_student_id_fkey(full_name,unique_code)')
        .order('updated_at', { ascending: false })
      if (role === 'student') {
        result = await supabase
          .from('results')
          .select('id, student_id, course_id, assignment_marks, project_marks, quiz_marks, exam_marks, total_marks, maximum_marks, percentage, grade, feedback, course:courses(title), student:profiles!results_student_id_fkey(full_name,unique_code)')
          .eq('student_id', profile.id)
          .order('updated_at', { ascending: false })
      }
    } else if (section === 'certificates') {
      result = await supabase
        .from('certificates')
        .select('id, certificate_id, student_id, course_id, completion_date, institute_name, signature_name, status, issued_at, completion_confirmed_at, revoked_at, revoke_reason, course:courses(title), student:profiles!certificates_student_id_fkey(full_name,unique_code)')
        .order('issued_at', { ascending: false })
      if (role === 'student') {
        result = await supabase
          .from('certificates')
          .select('id, certificate_id, course_id, completion_date, institute_name, signature_name, status, issued_at, course:courses(title), student:profiles!certificates_student_id_fkey(full_name,unique_code)')
          .eq('student_id', profile.id)
          .order('issued_at', { ascending: false })
      }
    } else if (section === 'announcements') {
      setRows([])
      return
    } else if (section === 'notifications') {
      result = await supabase
        .from('notifications')
        .select('id, title, body, read_at, link_path, created_at')
        .eq('recipient_id', profile.id)
        .order('created_at', { ascending: false })
    } else if (section === 'profile' || section === 'my-profile') {
      result = await supabase
        .from('profiles')
        .select('id, full_name, email, role, approval_status, unique_code, created_at')
        .eq('id', profile.id)
        .maybeSingle()
      if (result.error) throw result.error
      setRows(isRow(result.data) ? [result.data] : [])
      return
    } else if (section === 'settings') {
      result = await supabase
        .from('institute_settings')
        .select('key, value, updated_at')
        .order('key')
    }

    if (!result) {
      setRows([])
      return
    }
    if (result.error) throw result.error
    let nextRows = rowsFrom(result.data)
    if (
      role === 'student' &&
      ['video-lectures', 'coding-classroom', 'programming-notes', 'coding-exercises'].includes(section)
    ) {
      const lessonIds = nextRows.flatMap((row) => typeof row.id === 'string' ? [row.id] : [])
      const progress = lessonIds.length
        ? await supabase
            .from('lesson_progress')
            .select('lesson_id, completed_at')
            .eq('student_id', profile.id)
            .in('lesson_id', lessonIds)
        : { data: [], error: null }
      if (progress.error) throw progress.error
      const completedLessons = new Set(
        rowsFrom(progress.data)
          .filter((row) => typeof row.completed_at === 'string')
          .map((row) => row.lesson_id),
      )
      nextRows = nextRows.map((row) => ({
        ...row,
        is_completed: completedLessons.has(row.id),
      }))
    }

    if (selectedCourse !== 'all' && courseScopedSections.has(section)) {
      nextRows = nextRows.filter((row) => courseIdForRow(row) === selectedCourse)
    }
    if (
      selectedCategory !== 'all' &&
      courseScopedSections.has(section)
    ) {
      const validCourseIds = new Set(
        courses
          .filter((course) => course.category_id === selectedCategory)
          .map((course) => course.id),
      )
      nextRows = nextRows.filter((row) => validCourseIds.has(courseIdForRow(row)))
    }
    setRows(nextRows)
  }, [section, role, profile, selectedCourse, selectedCategory, courses])

  const refresh = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true)
    setError('')
    try {
      if (section === 'dashboard') await loadMetrics(profile)
      await loadScopeOptions()
      await loadSectionRows()
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : 'Could not load this section. Please try again.',
      )
    } finally {
      setLoading(false)
    }
  }, [section, profile, loadMetrics, loadScopeOptions, loadSectionRows])

  useEffect(() => {
    void Promise.resolve().then(() => refresh(false))
  }, [refresh])

  async function handleApproval(userId: string, nextStatus: 'approved' | 'rejected') {
    if (!supabase) return
    const rejectionReason = rejectionDrafts[userId]?.trim() || null
    if (nextStatus === 'rejected' && !rejectionReason) {
      setError('Add a brief reason before declining this request.')
      return
    }
    setSaving(true)
    setError('')
    setNotice('')
    const { error: updateError } = await supabase
      .from('profiles')
      .update({
        approval_status: nextStatus,
        rejection_reason: nextStatus === 'rejected' ? rejectionReason : null,
        approved_by: nextStatus === 'approved' ? profile.id : null,
        approved_at: nextStatus === 'approved' ? new Date().toISOString() : null,
      })
      .eq('id', userId)
    setSaving(false)
    if (updateError) {
      setError(updateError.message)
      return
    }
    setNotice(nextStatus === 'approved' ? 'Account approved.' : 'Request declined.')
    await refresh()
  }

  async function createManagedUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || (section !== 'students' && section !== 'teachers')) return
    setSaving(true)
    setError('')
    setNotice('')
    const { error: invokeError } = await supabase.functions.invoke('admin-create-user', {
      body: {
        fullName: managedUserName.trim(),
        email: managedUserEmail.trim(),
        password: managedUserPassword,
        role: section === 'students' ? 'student' : 'teacher',
      },
    })
    setSaving(false)
    if (invokeError) {
      setError(invokeError.message)
      return
    }
    setNotice(`${section === 'students' ? 'Student' : 'Teacher'} account created and approved.`)
    closeUserForm()
    await refresh()
  }

  function requestUserDeletion(row: Row) {
    if (typeof row.id !== 'string' || (row.role !== 'student' && row.role !== 'teacher')) {
      setError('This account cannot be deleted from user management.')
      return
    }
    setUserDeleteError('')
    setUserDeleteTarget(row)
  }

  async function deleteManagedUser() {
    if (!supabase || !userDeleteTarget || typeof userDeleteTarget.id !== 'string') return
    setDeletingUser(true)
    setUserDeleteError('')
    try {
      const { error: deleteError } = await supabase.functions.invoke('admin-delete-user', {
        body: { userId: userDeleteTarget.id },
      })
      if (deleteError) {
        setUserDeleteError(deleteError.message)
        return
      }
      const deletedName = displayCell(userDeleteTarget.full_name)
      setUserDeleteTarget(null)
      setNotice(`${deletedName} and their account data were deleted.`)
      await refresh()
    } catch (deleteError) {
      setUserDeleteError(
        deleteError instanceof Error ? deleteError.message : 'Could not delete this account.',
      )
    } finally {
      setDeletingUser(false)
    }
  }

  function closeUserForm() {
    if (saving) return
    setUserFormOpen(false)
    setManagedUserName('')
    setManagedUserEmail('')
    setManagedUserPassword('')
    setError('')
  }

  async function publishCourse(courseId: string) {
    if (!supabase) return
    setSaving(true)
    setError('')
    const { error: publishError } = await supabase
      .from('courses')
      .update({ status: 'published' })
      .eq('id', courseId)
    setSaving(false)
    if (publishError) {
      setError(publishError.message)
      return
    }
    setNotice('Course published.')
    await refresh()
  }

  async function handleEnrollment(enrollmentId: string, status: 'approved' | 'rejected') {
    if (!supabase) return
    setSaving(true)
    setError('')
    const { error: updateError } = await supabase
      .from('enrollments')
      .update({ status, reviewed_by: profile.id, reviewed_at: new Date().toISOString() })
      .eq('id', enrollmentId)
    setSaving(false)
    if (updateError) {
      setError(updateError.message)
      return
    }
    setNotice(`Enrollment ${status}.`)
    await refresh()
  }

  async function requestEnrollment(courseId: string) {
    if (!supabase) return
    setSaving(true)
    setError('')
    const { error: requestError } = await supabase
      .from('enrollments')
      .insert({ course_id: courseId, student_id: profile.id, status: 'pending' })
    setSaving(false)
    if (requestError) {
      setError(
        requestError.code === '23505'
          ? 'You have already requested or joined this course.'
          : requestError.message,
      )
      return
    }
    setNotice('Enrollment request sent for administrator review.')
    setEnrollmentStatus((previous) => ({ ...previous, [courseId]: 'pending' }))
  }

  async function saveCourse(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || !courseCategory) {
      setError('Choose a course category first.')
      return
    }
    const slug = courseTitle
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
    if (!slug) {
      setError('Enter a valid course title.')
      return
    }
    const durationHours = courseDurationHours.trim() ? Number(courseDurationHours) : null
    if (
      durationHours !== null &&
      (!Number.isFinite(durationHours) || durationHours < 0)
    ) {
      setError('Course duration must be a non-negative number.')
      return
    }
    setSaving(true)
    setError('')
    const values = {
      title: courseTitle.trim(),
      slug,
      description: courseDescription.trim(),
      category_id: courseCategory,
      duration_hours: durationHours,
      status: courseEditTarget ? courseStatus : 'draft',
    }
    let saveError: { code?: string; message: string } | null = null
    if (courseEditTarget && typeof courseEditTarget.id === 'string') {
      const result = await supabase
        .from('courses')
        .update(values)
        .eq('id', courseEditTarget.id)
        .select('id')
        .maybeSingle()
      saveError = result.error
      if (!result.error && !result.data) {
        saveError = { message: 'The course could not be found or updated.' }
      }
    } else {
      const result = await supabase
        .from('courses')
        .insert({ ...values, created_by: profile.id })
      saveError = result.error
    }
    setSaving(false)
    if (saveError) {
      setError(saveError.code === '23505'
        ? 'A course with this title already exists.'
        : saveError.message)
      return
    }
    setNotice(courseEditTarget ? 'Course updated.' : 'Course created as a draft.')
    closeCourseForm()
    await refresh()
  }

  function closeCourseForm() {
    if (saving) return
    setCourseFormOpen(false)
    setCourseEditTarget(null)
    setCourseTitle('')
    setCourseDescription('')
    setCourseCategory('')
    setCourseDurationHours('')
    setCourseStatus('draft')
    setError('')
  }

  function editCourse(row: Row) {
    if (
      typeof row.id !== 'string'
      || typeof row.title !== 'string'
      || typeof row.category_id !== 'string'
    ) {
      setError('This course record is incomplete and cannot be edited.')
      return
    }
    setError('')
    setCourseEditTarget(row)
    setCourseTitle(row.title)
    setCourseDescription(typeof row.description === 'string' ? row.description : '')
    setCourseCategory(row.category_id)
    setCourseDurationHours(
      typeof row.duration_hours === 'number' ? String(row.duration_hours) : '',
    )
    setCourseStatus(
      row.status === 'published' || row.status === 'archived' ? row.status : 'draft',
    )
    setCourseFormOpen(true)
  }

  async function createCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    const slug = newCategoryName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
    if (!slug) {
      setError('Enter a valid category name.')
      return
    }
    setSaving(true)
    setError('')
    const { error: insertError } = await supabase
      .from('course_categories')
      .insert({ name: newCategoryName.trim(), slug })
    setSaving(false)
    if (insertError) {
      setError(insertError.code === '23505' ? 'That category already exists.' : insertError.message)
      return
    }
    setNotice('Course category added.')
    setNewCategoryName('')
    await refresh()
  }

  async function handleLogout() {
    setLoggingOut(true)
    try {
      await signOut()
      navigate('/', { replace: true })
    } catch (logoutError) {
      setError(logoutError instanceof Error ? logoutError.message : 'Could not sign out.')
      setLogoutConfirmationOpen(false)
    } finally {
      setLoggingOut(false)
    }
  }

  const filterable = courseScopedSections.has(section)
  const tableColumns = useMemo(() => {
    if (section === 'students' || section === 'teachers') {
      return ['full_name', 'unique_code', 'email', 'approval_status', 'created_at', 'actions']
    }
    if (section === 'courses') {
      return ['title', 'category', 'teacher', 'status', 'duration_hours', 'actions']
    }
    if (section === 'my-courses') return ['title', 'category', 'status', 'duration_hours']
    if (section === 'enrollments') return ['student', 'course', 'status', 'requested_at']
    if (section === 'assignments' || section === 'projects' || section === 'my-projects') {
      return ['title', 'course', 'status', 'due_at', 'total_marks']
    }
    if (section === 'student-submissions') {
      return ['student', 'assignment', 'course', 'status', 'submitted_at', 'score']
    }
    if (section === 'submit-projects') {
      return ['project', 'status', 'submitted_at', 'score', 'feedback']
    }
    if (section.startsWith('quizzes')) {
      return ['title', 'course', 'status', 'time_limit_minutes', 'total_marks', 'passing_marks', 'opens_at', 'closes_at']
    }
    if (section.includes('results')) {
      return ['student', 'course', 'assignment_marks', 'project_marks', 'quiz_marks', 'exam_marks', 'total_marks', 'percentage', 'grade', 'feedback']
    }
    if (section === 'certificates') {
      return ['certificate_id', 'student', 'course', 'completion_date', 'status']
    }
    if (section === 'announcements') return ['title', 'course', 'published_at', 'body']
    if (section === 'notifications') return ['title', 'created_at', 'read_at', 'body']
    if (section === 'settings') return ['key', 'value', 'updated_at']
    if (section === 'profile' || section === 'my-profile') {
      return ['full_name', 'unique_code', 'email', 'role', 'approval_status', 'created_at']
    }
    return ['title', 'course', 'lesson_type', 'duration_minutes', 'is_published']
  }, [section])

  const filteredRows = useMemo(() => {
    const query = recordSearch.trim().toLocaleLowerCase()
    if (section === 'students' || section === 'teachers') {
      return rows.filter((row) => {
        const statusMatches = selectedStatus === 'all' || row.approval_status === selectedStatus
        const searchMatches =
          !query ||
          [row.full_name, row.email, row.unique_code].some(
            (value) => typeof value === 'string' && value.toLocaleLowerCase().includes(query),
          )
        return statusMatches && searchMatches
      })
    }
    if (
      query &&
      ['enrollments', 'results-gradebook', 'results', 'certificates'].includes(section)
    ) {
      return rows.filter((row) => JSON.stringify(row).toLocaleLowerCase().includes(query))
    }
    return rows
  }, [recordSearch, rows, section, selectedStatus])
  const pendingRows = filteredRows.filter((row) => row.approval_status === 'pending')
  const logoutButton = (
    <button
      className="sidebar-logout"
      onClick={() => setLogoutConfirmationOpen(true)}
      type="button"
    >
      <LogOut size={17} />
      <span>Sign out</span>
    </button>
  )

  if (section !== 'dashboard' && !items.some((item) => item.id === section)) {
    return <Navigate to={dashboardBase} replace />
  }

  return (
    <div className="dashboard-shell">
      {mobileOpen && (
        <button
          aria-label="Close navigation menu"
          className="sidebar-backdrop"
          onClick={() => {
            setMobileOpen(false)
            setNotice('')
          }}
          type="button"
        />
      )}
      <aside className={`dashboard-sidebar ${mobileOpen ? 'dashboard-sidebar-open' : ''}`}>
        <div className="dashboard-brand">
          <img src={logoUrl} alt="" />
          <div>
            <strong>INNOVEXA.LMS</strong>
            <span>Learn. Grow. Innovate.</span>
          </div>
          <button
            aria-label="Close navigation menu"
            className="sidebar-close"
            onClick={() => setMobileOpen(false)}
            type="button"
          >
            <X size={19} />
          </button>
        </div>
        <div className="sidebar-user">
          <span className="sidebar-avatar">{profile.full_name.slice(0, 1).toUpperCase()}</span>
          <span className="sidebar-user-copy">
            <strong>{profile.full_name}</strong>
            <span>
              {profile.unique_code || `${role[0].toUpperCase() + role.slice(1)} portal`}
            </span>
          </span>
          <ChevronDown size={15} />
        </div>
        <nav aria-label={`${role} navigation`} className="dashboard-nav">
          {items.map(({ id, label, icon: Icon }) => (
            <NavLink
              className={({ isActive }) => `dashboard-nav-link${isActive ? ' active' : ''}`}
              end={id === 'dashboard'}
              key={id}
              onClick={() => setMobileOpen(false)}
              to={`${dashboardBase}${id === 'dashboard' ? '' : `/${id}`}`}
            >
              <Icon size={17} />
              <span>{label}</span>
              {id === 'announcements' && announcementUnreadCount > 0 && (
                <span className="sidebar-unread-badge">{announcementUnreadCount}</span>
              )}
              {id === 'notifications' && adminNotificationUnreadCount > 0 && (
                <span className="sidebar-unread-badge">{adminNotificationUnreadCount}</span>
              )}
              {id === 'notifications' && recipientNotificationUnreadCount > 0 && (
                <span className="sidebar-unread-badge">{recipientNotificationUnreadCount}</span>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-footer">
          <span>INNOVEXA.LMS · 1.0</span>
          {logoutButton}
        </div>
      </aside>

      <div className="dashboard-main">
        <header className="dashboard-topbar">
          <button
            aria-label="Open navigation menu"
            className="mobile-menu-button"
            onClick={() => setMobileOpen(true)}
            type="button"
          >
            <Menu size={21} />
          </button>
          <div className="topbar-title">
            <span>Learning management</span>
            <strong>{activeItem.label}</strong>
          </div>
          <div className="topbar-actions">
            <span className="topbar-role">{role}</span>
            <button className="topbar-icon-button" onClick={() => void refresh()} title="Refresh data" type="button">
              <Activity size={17} />
            </button>
            <Link
              aria-label={`${announcementUnreadCount} unread announcements`}
              className="topbar-icon-button topbar-bell"
              to={`${dashboardBase}/announcements`}
              title="Announcements"
            >
              <Bell size={17} />
              {announcementUnreadCount > 0 && (
                <span className="topbar-unread-badge">{announcementUnreadCount}</span>
              )}
            </Link>
            <button
              aria-label="Sign out"
              className="topbar-avatar"
              onClick={() => setLogoutConfirmationOpen(true)}
              title="Sign out"
              type="button"
            >
              {profile.full_name.slice(0, 1).toUpperCase()}
            </button>
          </div>
        </header>

        <main className="dashboard-content">
          <div className="dashboard-page-heading">
            <div>
              <p className="dashboard-eyebrow">{role} workspace</p>
              <h1>
                {section === 'dashboard'
                  ? role === 'admin'
                    ? 'Welcome to Innovexa Admin Workspace'
                    : `Welcome, ${profile.full_name.split(' ')[0]}`
                  : activeItem.label}
              </h1>
              <p>
                {section === 'dashboard'
                  ? role === 'admin'
                    ? 'Your institute at a glance. Manage learners, educators, and courses from one workspace.'
                    : role === 'teacher'
                      ? 'Your assigned learning spaces and work to review.'
                      : 'Pick up where you left off in your learning journey.'
                  : sectionDescription(role, section)}
              </p>
            </div>
            <button className="dashboard-refresh" disabled={loading} onClick={() => void refresh()} type="button">
              <Activity size={16} />
              Refresh
            </button>
          </div>

          {error && !userFormOpen && !courseFormOpen && (
            <div className="dashboard-alert dashboard-alert-error" role="alert">
              <AlertCircle size={18} />
              <span>{error}</span>
              <button onClick={() => setError('')} type="button" aria-label="Dismiss error">
                <X size={16} />
              </button>
            </div>
          )}
          {notice && (
            <div className="dashboard-alert dashboard-alert-success" role="status">
              <Check size={18} />
              <span>{notice}</span>
              <button onClick={() => setNotice('')} type="button" aria-label="Dismiss notification">
                <X size={16} />
              </button>
            </div>
          )}

          {section === 'dashboard' && (
            <section aria-label="Dashboard statistics" className="metric-grid">
              {metrics.map(({ label, value, icon: Icon, tone }) => (
                <article className="metric-card" key={label}>
                  <span className={`metric-icon metric-${tone}`}>
                    <Icon size={20} />
                  </span>
                  <span className="metric-label">{label}</span>
                  <strong>{loading ? '—' : value ?? '—'}</strong>
                  <span className="metric-footnote">Live Supabase data</span>
                </article>
              ))}
            </section>
          )}

          {(section === 'students' || section === 'teachers') && role === 'admin' && (
            <section className="data-panel">
              <div className="panel-heading">
                <div>
                  <h2>{section === 'students' ? 'Student accounts' : 'Teacher accounts'}</h2>
                  <p>Review account requests and manage approval status.</p>
                </div>
                <div className="panel-heading-actions">
                  <label className="account-search">
                    <Search aria-hidden="true" size={16} />
                    <input
                      aria-label={`Search ${section} by name, email, or unique ID`}
                      onChange={(event) => setRecordSearch(event.target.value)}
                      placeholder="Search name, email, or ID"
                      type="search"
                      value={recordSearch}
                    />
                  </label>
                  <button
                    className="dashboard-primary-button"
                    onClick={() => {
                      setError('')
                      setUserFormOpen(true)
                    }}
                    type="button"
                  >
                    <Plus size={15} /> Add {section === 'students' ? 'student' : 'teacher'}
                  </button>
                  <div className="segmented-control" aria-label="Filter accounts">
                    {['pending', 'approved', 'rejected', 'all'].map((status) => (
                      <button
                        aria-pressed={selectedStatus === status}
                        className={selectedStatus === status ? 'selected' : ''}
                        key={status}
                        onClick={() => setSelectedStatus(status)}
                        type="button"
                      >
                        {status === 'all' ? 'All' : status[0].toUpperCase() + status.slice(1)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              {selectedStatus === 'pending' ? (
                <div className="approval-queue">
                  <div className="approval-queue-heading">
                    <div>
                      <h3 className="approval-queue-title">Pending approval requests</h3>
                      <p className="approval-queue-description">
                        Review each {section === 'students' ? 'student' : 'teacher'} request and decide who can access
                        the portal.
                      </p>
                    </div>
                    <span
                      className={`approval-queue-count${pendingRows.length ? '' : ' approval-queue-count-clear'}`}
                    >
                      {pendingRows.length} {pendingRows.length === 1 ? 'request' : 'requests'} awaiting review
                    </span>
                  </div>
                  {loading ? (
                    <div className="table-loading">Loading pending requests…</div>
                  ) : pendingRows.length ? (
                    <div className="approval-row-list">
                      {pendingRows.map((row) => (
                        <article className="approval-request-card account-approval-card" key={String(row.id)}>
                          <div className="approval-request-copy account-approval-copy">
                            <div className="approval-request-identity account-approval-identity">
                              <strong>{displayCell(row.full_name)}</strong>
                              <span className="account-approval-status">Pending review</span>
                            </div>
                            <span className="account-approval-email">{displayCell(row.email)}</span>
                            <span className="account-approval-submitted">
                              Request submitted {formatDateValue(row.created_at)}
                            </span>
                          </div>
                          <div className="approval-request-actions account-approval-actions">
                            <label className="approval-reason-field">
                              <span className="approval-reason-heading">
                                <strong>Rejection reason</strong>
                                <small>Required only if declining</small>
                              </span>
                              <textarea
                                className="account-rejection-field"
                                maxLength={500}
                                onChange={(event) =>
                                  setRejectionDrafts((previous) => ({
                                    ...previous,
                                    [String(row.id)]: event.target.value,
                                  }))
                                }
                                placeholder="Explain clearly why this request cannot be approved..."
                                rows={3}
                                value={rejectionDrafts[String(row.id)] || ''}
                              />
                            </label>
                            <div className="approval-decision-actions">
                              <button
                                className="small-action small-action-approve"
                                disabled={saving}
                                onClick={() => void handleApproval(String(row.id), 'approved')}
                                type="button"
                              >
                                <Check size={15} /> Approve
                              </button>
                              <button
                                className="small-action small-action-reject"
                                disabled={saving}
                                onClick={() => void handleApproval(String(row.id), 'rejected')}
                                type="button"
                              >
                                <X size={15} /> Reject
                              </button>
                              <button
                                className="small-action small-action-reject"
                                disabled={saving || deletingUser}
                                onClick={() => requestUserDeletion(row)}
                                type="button"
                              >
                                <Trash2 size={15} /> Delete user
                              </button>
                            </div>
                          </div>
                        </article>
                      ))}
                    </div>
                  ) : (
                    <div className="approval-queue-empty">
                      <strong>All caught up</strong>
                      <span>
                        There are no pending {section === 'students' ? 'student' : 'teacher'} requests to review.
                      </span>
                    </div>
                  )}
                </div>
              ) : (
                renderTable(
                  filteredRows,
                  tableColumns,
                  loading,
                  sectionEmptyState(role, section, selectedStatus),
                  activeItem.icon,
                  (row) => (
                    <button
                      aria-label={`Delete ${displayCell(row.full_name)}`}
                      className="small-action small-action-reject"
                      disabled={deletingUser}
                      onClick={() => requestUserDeletion(row)}
                      type="button"
                    >
                      <Trash2 size={14} /> Delete
                    </button>
                  ),
                )
              )}
              {section === 'teachers' && (
                <TeacherAssignmentManager
                  courses={courses}
                  teachers={teachers}
                  onChanged={() => void refresh()}
                />
              )}
            </section>
          )}

          {section === 'courses' && role === 'admin' && (
            <section className="data-panel">
              <div className="panel-heading">
                <div>
                  <h2>Course catalog</h2>
                  <p>Manage a category-driven course catalog.</p>
                </div>
                <button
                  className="dashboard-primary-button"
                  onClick={() => {
                    setError('')
                    setCourseFormOpen(true)
                  }}
                  type="button"
                >
                  <Plus size={16} /> Add course
                </button>
              </div>
              <div className="course-management-tools">
                <TeacherAssignmentManager
                  courses={courses}
                  teachers={teachers}
                  onChanged={() => void refresh()}
                />
              <form className="inline-category-form" onSubmit={createCategory}>
                <div className="course-tool-heading">
                  <strong>Course categories</strong>
                  <span>Add categories as your training catalog grows.</span>
                </div>
                <input
                  id="newCategory"
                  aria-label="New course category"
                  maxLength={80}
                  onChange={(event) => setNewCategoryName(event.target.value)}
                  placeholder="e.g. Web Development"
                  value={newCategoryName}
                />
                <button className="small-action" disabled={saving} type="submit">
                  <Plus size={15} /> Add category
                </button>
              </form>
              </div>
              <CourseEnrollmentManager
                adminId={profile.id}
                courses={courses}
                onChanged={() => void refresh(false)}
              />
              {renderTable(
                rows,
                tableColumns,
                loading,
                sectionEmptyState(role, section),
                activeItem.icon,
                (row) => (
                  <button
                    aria-label={`Edit ${displayCell(row.title)}`}
                    className="small-action"
                    onClick={() => editCourse(row)}
                    type="button"
                  >
                    <Pencil size={14} /> Edit
                  </button>
                ),
              )}
              {!loading && rows.some((row) => row.status === 'draft') && (
                <div className="approval-row-list">
                  {rows.filter((row) => row.status === 'draft').map((row) => (
                    <article className="approval-request-card" key={String(row.id)}>
                      <div className="approval-request-copy">
                        <strong>{displayCell(row.title)}</strong>
                        <span>Draft · {displayCell(row.category)}</span>
                      </div>
                      <button
                        className="small-action small-action-approve"
                        disabled={saving}
                        onClick={() => void publishCourse(String(row.id))}
                        type="button"
                      >
                        <Check size={15} /> Publish course
                      </button>
                    </article>
                  ))}
                </div>
              )}
            </section>
          )}

          {section === 'my-courses' && role === 'student' && (
            <section className="course-card-grid">
              {loading ? (
                <div className="empty-state">Loading enrolled courses…</div>
              ) : rows.length === 0 ? (
                <div className="empty-state">
                  <BookOpen size={25} />
                  <strong>No enrolled courses yet</strong>
                  <span>Approved course enrollments will appear here. Browse the Course Catalog to request access.</span>
                </div>
              ) : rows.map((row) => (
                <article className="course-learner-card" key={String(row.id)}>
                  <span className="course-learner-icon"><BookOpenCheck size={20} /></span>
                  <span className="course-category-label">{displayCell(row.category)}</span>
                  <h2>{displayCell(row.title)}</h2>
                  <span className="status-pill status-approved">Enrolled</span>
                  <button
                    className="dashboard-text-link"
                    onClick={() => {
                      setSelectedCategory(String(row.category_id))
                      setSelectedCourse(String(row.id))
                      navigate(`${dashboardBase}/coding-classroom`)
                    }}
                    type="button"
                  >
                    Open course <ArrowRight size={15} />
                  </button>
                </article>
              ))}
            </section>
          )}

          {section === 'course-catalog' && role === 'student' && (
            <section className="course-card-grid">
              {loading ? (
                <div className="empty-state">Loading course catalog…</div>
              ) : rows.length === 0 ? (
                <div className="empty-state">
                  <BookOpen size={25} />
                  <strong>No published courses yet</strong>
                  <span>Published courses will appear here when they are available to students.</span>
                </div>
              ) : rows.map((row) => {
                const courseId = String(row.id)
                const status = enrollmentStatus[courseId]
                return (
                  <article className="course-learner-card" key={courseId}>
                    <span className="course-learner-icon"><BookOpenCheck size={20} /></span>
                    <span className="course-category-label">{displayCell(row.category)}</span>
                    <h2>{displayCell(row.title)}</h2>
                    <span className={`status-pill status-${status || 'available'}`}>
                      {status || 'Available to enroll'}
                    </span>
                    {status === 'approved' ? (
                      <button
                        className="dashboard-text-link"
                        onClick={() => {
                          setSelectedCategory(String(row.category_id))
                          setSelectedCourse(courseId)
                          navigate(`${dashboardBase}/coding-classroom`)
                        }}
                        type="button"
                      >
                        Open course <ArrowRight size={15} />
                      </button>
                    ) : !status ? (
                      <button
                        className="dashboard-primary-button"
                        disabled={saving}
                        onClick={() => void requestEnrollment(courseId)}
                        type="button"
                      >
                        Request enrollment <ArrowRight size={15} />
                      </button>
                    ) : null}
                  </article>
                )
              })}
            </section>
          )}

          {section === 'enrollments' && role === 'admin' && (
            <section className="data-panel">
              <div className="panel-heading">
                <div>
                  <h2>Enrollment requests</h2>
                  <p>Approve course access requests separately from account approval.</p>
                </div>
                <label className="account-search">
                  <Search aria-hidden="true" size={16} />
                  <input
                    aria-label="Search enrollments by student name, email, unique ID, or course"
                    onChange={(event) => setRecordSearch(event.target.value)}
                    placeholder="Search student, course, or ID"
                    type="search"
                    value={recordSearch}
                  />
                </label>
              </div>
              {renderTable(filteredRows, tableColumns, loading, sectionEmptyState(role, section), activeItem.icon)}
              <div className="approval-row-list">
                {filteredRows.filter((row) => row.status === 'pending').map((row) => (
                  <article className="approval-request-card" key={String(row.id)}>
                    <div className="approval-request-copy">
                      <strong>{displayCell(row.student)}</strong>
                      <span>{displayCell(row.course)}</span>
                      <small>Enrollment pending</small>
                    </div>
                    <div className="approval-request-actions">
                      <button
                        className="small-action small-action-approve"
                        disabled={saving}
                        onClick={() => void handleEnrollment(String(row.id), 'approved')}
                        type="button"
                      >
                        <Check size={15} /> Approve
                      </button>
                      <button
                        className="small-action small-action-reject"
                        disabled={saving}
                        onClick={() => void handleEnrollment(String(row.id), 'rejected')}
                        type="button"
                      >
                        <X size={15} /> Decline
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}

          {section === 'announcements' && (
            <section className="data-panel announcement-module-panel">
              <AnnouncementModule
                onUnreadChange={refreshAnnouncementUnreadCount}
                profile={profile}
                role={role}
              />
            </section>
          )}

          {section === 'certificates' && (
            <section className="data-panel certificate-module-panel">
              <CertificateModule profile={profile} role={role} />
            </section>
          )}

          {isAssessmentSection(section) && (
            <section className="data-panel assessment-module-panel">
              <AssessmentModule
                profile={profile}
                role={role}
                section={section}
              />
            </section>
          )}
          {isLearningWorkflowSection(role, section) && (
            <section className="data-panel learning-workflow-panel">
              <LearningWorkflowModule
                onNotificationsChanged={() => void refreshRecipientNotificationUnreadCount()}
                profile={profile}
                section={section}
              />
            </section>
          )}
          {section === 'coding-exercises' && (role === 'student' || role === 'teacher') && (
            <section className="data-panel coding-exercise-module-panel">
              <CodingExerciseModule profile={profile} role={role} />
            </section>
          )}
          {role === 'admin' && isAdminOperationsSection(section) && (
            <section className="data-panel admin-operations-panel">
              <AdminOperationsModule
                onNotificationsChanged={() => void refreshAdminNotificationUnreadCount()}
                profile={profile}
                section={section}
              />
            </section>
          )}

          {section !== 'dashboard' &&
            !isAssessmentSection(section) &&
            !isLearningWorkflowSection(role, section) &&
            !(section === 'coding-exercises' && (role === 'student' || role === 'teacher')) &&
            !(role === 'admin' && isAdminOperationsSection(section)) &&
            !(section === 'announcements') &&
            !(section === 'certificates') &&
            !((section === 'students' || section === 'teachers') && role === 'admin') &&
            !(section === 'courses' && role === 'admin') &&
            !(section === 'my-courses' && role === 'student') &&
            !(section === 'course-catalog' && role === 'student') &&
            !(section === 'enrollments' && role === 'admin') && (
              <section className="data-panel">
                <div className="panel-heading">
                  <div>
                    <h2>{activeItem.label}</h2>
                    <p>{sectionDescription(role, section)}</p>
                  </div>
                  {['results-gradebook', 'results', 'certificates'].includes(section) && (
                    <label className="account-search">
                      <Search aria-hidden="true" size={16} />
                      <input
                        aria-label={`Search ${activeItem.label} by student name, unique ID, or course`}
                        onChange={(event) => setRecordSearch(event.target.value)}
                        placeholder="Search student, course, or ID"
                        type="search"
                        value={recordSearch}
                      />
                    </label>
                  )}
                </div>
                {filterable && (
                  <div className="course-filter-bar">
                    <label>
                      <span>Category</span>
                      <select
                        onChange={(event) => {
                          setSelectedCategory(event.target.value)
                          setSelectedCourse('all')
                        }}
                        value={selectedCategory}
                      >
                        <option value="all">All categories</option>
                        {categories.map((category) => (
                          <option key={category.id} value={category.id}>{category.name}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>Course</span>
                      <select
                        onChange={(event) => setSelectedCourse(event.target.value)}
                        value={selectedCourse}
                      >
                        <option value="all">All courses</option>
                        {filteredCourses.map((course) => (
                          <option key={course.id} value={course.id}>{course.title}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}
                {role === 'admin' &&
                  ['assignments', 'projects', 'quizzes-exams', 'results-gradebook'].includes(section) && (
                    <div className="audit-note">
                      <ShieldCheck size={16} />
                      Read-only oversight: only assigned teachers can create, edit, or grade course assessments.
                    </div>
                  )}
                {section === 'assignments' && role === 'teacher' && (
                  <AssessmentCreator
                    kind="assignment"
                    courses={courses}
                    preselectedCourse={selectedCourse}
                    teacherId={profile.id}
                    onCreated={() => void refresh()}
                  />
                )}
                {section === 'projects' && role === 'teacher' && (
                  <AssessmentCreator
                    kind="project"
                    courses={courses}
                    preselectedCourse={selectedCourse}
                    teacherId={profile.id}
                    onCreated={() => void refresh()}
                  />
                )}
                {section === 'quizzes-tests' && role === 'teacher' && (
                  <TeacherQuizPanel
                    courses={courses}
                    preselectedCourse={selectedCourse}
                    teacherId={profile.id}
                  />
                )}
                {section === 'quizzes-exams' && role === 'student' && (
                  loading ? (
                    <div className="table-loading" role="status">
                      <span className="loading-spinner" /> Loading quizzes…
                    </div>
                  ) : (
                    <StudentQuizPanel
                      rows={filteredRows}
                      studentId={profile.id}
                      onChanged={() => void refresh(false)}
                    />
                  )
                )}
                {[
                  'video-lectures',
                  'coding-lessons',
                  'study-materials',
                  'coding-exercises',
                ].includes(section) && role === 'teacher' && (
                  <LessonCreator
                    courses={courses}
                    initialType={
                      section === 'video-lectures'
                        ? 'video'
                        : section === 'coding-lessons' || section === 'coding-exercises'
                          ? 'coding'
                          : 'reading'
                    }
                    preselectedCourse={selectedCourse}
                    onCreated={() => void refresh()}
                  />
                )}
                {[
                  'video-lectures',
                  'coding-classroom',
                  'programming-notes',
                  'coding-exercises',
                ].includes(section) && role === 'student' ? (
                  <>
                    {section === 'coding-classroom' && (
                      <CodingExerciseModule profile={profile} role="student" />
                    )}
                    <div className="work-card-list">
                      {loading ? (
                        <div className="table-loading" role="status">
                          <span className="loading-spinner" /> Loading lessons…
                        </div>
                      ) : filteredRows.length === 0 ? (
                        <div className="empty-state">
                          <BookOpen size={24} />
                          <strong>No lessons published</strong>
                          <span>Published course lessons will appear here.</span>
                        </div>
                      ) : filteredRows.map((row) => (
                        <LessonCard
                          key={String(row.id)}
                          row={row}
                          studentId={profile.id}
                        />
                      ))}
                    </div>
                  </>
                ) : (section === 'assignments' || section === 'my-projects') && role === 'student' ? (
                  <div className="work-card-list">
                    {loading ? (
                      <div className="table-loading" role="status">
                        <span className="loading-spinner" /> Loading work…
                      </div>
                    ) : rows.length === 0 ? (
                      <div className="empty-state">
                        <ClipboardList size={24} />
                        <strong>No published work</strong>
                        <span>Published work for your enrolled courses will appear here.</span>
                      </div>
                    ) : rows.map((row) => (
                      <StudentWorkCard
                        key={String(row.id)}
                        row={row}
                        studentId={profile.id}
                        kind={section === 'assignments' ? 'assignment' : 'project'}
                        onSubmitted={() => void refresh(false)}
                      />
                    ))}
                  </div>
                ) : section === 'student-submissions' && role === 'teacher' ? (
                  <div className="work-card-list">
                    {loading ? (
                      <div className="table-loading" role="status">
                        <span className="loading-spinner" /> Loading submissions…
                      </div>
                    ) : rows.length === 0 ? (
                      <div className="empty-state">
                        <ClipboardCheck size={24} />
                        <strong>No submissions to review</strong>
                        <span>Submitted assignment work from your courses will appear here.</span>
                      </div>
                    ) : rows.map((row) => (
                      <SubmissionReviewCard
                        key={String(row.id)}
                        row={row}
                        onGraded={() => void refresh(false)}
                      />
                    ))}
                  </div>
                ) : section === 'certificates' && role === 'admin' ? (
                  <CertificateAdminPanel
                    courses={filteredCourses}
                    preselectedCourse={selectedCourse}
                    rows={rows}
                    adminId={profile.id}
                    onChanged={() => void refresh()}
                  />
                ) : section === 'certificates' && role === 'student' ? (
                  <div className="certificate-grid">
                    {loading ? (
                      <div className="table-loading" role="status">
                        <span className="loading-spinner" /> Loading certificates…
                      </div>
                    ) : rows.length === 0 ? (
                      <div className="empty-state">
                        <Award size={24} />
                        <strong>No certificates yet</strong>
                        <span>Certificates issued by the institute will appear here.</span>
                      </div>
                    ) : filteredRows.map((row) => (
                      <CertificateCard
                        key={String(row.id)}
                        row={row}
                        studentName={profile.full_name}
                        studentCode={profile.unique_code}
                      />
                    ))}
                  </div>
                ) : section === 'profile' || section === 'my-profile' ? (
                  <ProfileEditor profile={profile} onUpdated={() => void refresh()} />
                ) : (
                  renderTable(
                    filteredRows,
                    tableColumns,
                    loading,
                    sectionEmptyState(role, section),
                    activeItem.icon,
                  )
                )}
              </section>
            )}

          {section === 'dashboard' && role === 'admin' && (
            <section className="dashboard-bottom-grid">
              <article className="data-panel">
                <div className="panel-heading">
                  <div>
                    <h2>Approval queues</h2>
                    <p>Review new account requests by portal.</p>
                  </div>
                </div>
                <div className="quick-links">
                  <Link to={`${dashboardBase}/students`}>
                    <GraduationCap size={18} /> Student requests <ArrowRight size={15} />
                  </Link>
                  <Link to={`${dashboardBase}/teachers`}>
                    <Users size={18} /> Teacher requests <ArrowRight size={15} />
                  </Link>
                  <Link to={`${dashboardBase}/enrollments`}>
                    <BookOpen size={18} /> Course enrollment requests <ArrowRight size={15} />
                  </Link>
                </div>
              </article>
              <article className="dashboard-welcome-card">
                <span className="metric-icon metric-teal"><ShieldCheck size={20} /></span>
                <h2>Secure by role</h2>
                <p>Account approvals, course access, and data visibility are checked by Supabase policies—not just the interface.</p>
              </article>
            </section>
          )}

          {section === 'dashboard' && role !== 'admin' && (
            <section className="dashboard-bottom-grid">
              <article className="dashboard-welcome-card dashboard-welcome-wide">
                <span className="metric-icon metric-teal">
                  {role === 'teacher' ? <BookOpenCheck size={20} /> : <GraduationCap size={20} />}
                </span>
                <h2>{role === 'teacher' ? 'Your teaching space' : 'Your learning space'}</h2>
                <p>
                  {role === 'teacher'
                    ? 'Courses and student work are limited to the courses assigned to you.'
                    : 'Course materials and assessments become available when your enrollment is approved.'}
                </p>
                <Link className="dashboard-text-link" to={`${dashboardBase}/${role === 'teacher' ? 'my-courses' : 'my-courses'}`}>
                  Open my courses <ArrowRight size={15} />
                </Link>
              </article>
            </section>
          )}
        </main>
      </div>
      {userFormOpen && (section === 'students' || section === 'teachers') && (
        <DashboardModal
          closeDisabled={saving}
          description={`Create an approved ${section === 'students' ? 'student' : 'teacher'} account for your institute.`}
          onClose={closeUserForm}
          title={`Add ${section === 'students' ? 'student' : 'teacher'}`}
        >
          <form className="dashboard-form dashboard-modal-form" onSubmit={createManagedUser}>
            {error && <div className="dashboard-alert dashboard-alert-error modal-form-error" role="alert">{error}</div>}
            <label className="dashboard-form-wide">
              Full name
              <input
                autoComplete="name"
                autoFocus
                maxLength={120}
                minLength={2}
                onChange={(event) => setManagedUserName(event.target.value)}
                required
                value={managedUserName}
              />
            </label>
            <label className="dashboard-form-wide">
              Email address
              <input
                autoComplete="email"
                onChange={(event) => setManagedUserEmail(event.target.value)}
                required
                type="email"
                value={managedUserEmail}
              />
            </label>
            <label className="dashboard-form-wide">
              Temporary password
              <input
                autoComplete="new-password"
                minLength={12}
                onChange={(event) => setManagedUserPassword(event.target.value)}
                required
                type="password"
                value={managedUserPassword}
              />
            </label>
            <div className="dashboard-form-actions">
              <button className="dashboard-secondary-button" disabled={saving} onClick={closeUserForm} type="button">
                Cancel
              </button>
              <button className="dashboard-primary-button" disabled={saving} type="submit">
                {saving ? 'Creating…' : 'Create approved account'}
              </button>
            </div>
          </form>
        </DashboardModal>
      )}
      {courseFormOpen && section === 'courses' && (
        <DashboardModal
          closeDisabled={saving}
          description={courseEditTarget
            ? 'Update the course catalog details and visibility without changing its enrollments or learning records.'
            : 'Add a course to the catalog. New courses are saved as drafts until you publish them.'}
          onClose={closeCourseForm}
          title={courseEditTarget ? 'Edit course' : 'Create a course'}
        >
          <form className="dashboard-form dashboard-modal-form" onSubmit={saveCourse}>
            {error && <div className="dashboard-alert dashboard-alert-error modal-form-error" role="alert">{error}</div>}
            <label className="dashboard-form-wide">
              Course title
              <input
                autoFocus
                maxLength={160}
                onChange={(event) => setCourseTitle(event.target.value)}
                required
                value={courseTitle}
              />
            </label>
            <label className="dashboard-form-wide">
              Category
              <select
                onChange={(event) => setCourseCategory(event.target.value)}
                required
                value={courseCategory}
              >
                <option value="">Choose a category</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>{category.name}</option>
                ))}
              </select>
            </label>
            <label className="dashboard-form-wide">
              Description
              <textarea
                onChange={(event) => setCourseDescription(event.target.value)}
                rows={4}
                value={courseDescription}
              />
            </label>
            <label className="dashboard-form-wide">
              Duration (hours)
              <input
                min="0"
                onChange={(event) => setCourseDurationHours(event.target.value)}
                step="0.5"
                type="number"
                value={courseDurationHours}
              />
            </label>
            {courseEditTarget && (
              <label className="dashboard-form-wide">
                Course status
                <select
                  onChange={(event) =>
                    setCourseStatus(event.target.value as typeof courseStatus)
                  }
                  value={courseStatus}
                >
                  <option value="draft">Draft</option>
                  <option value="published">Published</option>
                  <option value="archived">Archived</option>
                </select>
              </label>
            )}
            <div className="dashboard-form-actions">
              <button className="dashboard-secondary-button" disabled={saving} onClick={closeCourseForm} type="button">
                Cancel
              </button>
              <button className="dashboard-primary-button" disabled={saving || categories.length === 0} type="submit">
                {saving
                  ? 'Saving…'
                  : courseEditTarget
                    ? 'Save course'
                    : 'Create draft course'}
              </button>
            </div>
            {categories.length === 0 && (
              <p className="dashboard-form-note">
                Add a course category in Course tools before creating a course.
              </p>
            )}
          </form>
        </DashboardModal>
      )}
      {userDeleteTarget && (
        <DashboardModal
          closeDisabled={deletingUser}
          description="This permanently deletes the Auth account and profile. Enrollments, submissions, results, and student certificates are removed; course content created by this user is retained under the administrator."
          onClose={() => setUserDeleteTarget(null)}
          title="Delete this user account?"
        >
          <div className="logout-confirmation">
            <p>
              Delete <strong>{displayCell(userDeleteTarget.full_name)}</strong>
              {typeof userDeleteTarget.unique_code === 'string'
                ? ` (${userDeleteTarget.unique_code})`
                : ''}?
              This action cannot be undone.
            </p>
            {userDeleteError && (
              <div className="dashboard-alert dashboard-alert-error" role="alert">
                <AlertCircle size={17} /> <span>{userDeleteError}</span>
              </div>
            )}
            <div className="dashboard-form-actions">
              <button
                autoFocus
                className="dashboard-secondary-button"
                disabled={deletingUser}
                onClick={() => setUserDeleteTarget(null)}
                type="button"
              >
                Cancel
              </button>
              <button
                className="dashboard-danger-button"
                disabled={deletingUser}
                onClick={() => void deleteManagedUser()}
                type="button"
              >
                <Trash2 size={15} />
                {deletingUser ? 'Deleting…' : 'Delete user'}
              </button>
            </div>
          </div>
        </DashboardModal>
      )}
      {logoutConfirmationOpen && (
        <DashboardModal
          closeDisabled={loggingOut}
          description="You can sign back in anytime to continue managing your institute."
          onClose={() => setLogoutConfirmationOpen(false)}
          title="Sign out of INNOVEXA.LMS?"
        >
          <div className="logout-confirmation">
            <p>Are you sure you want to sign out?</p>
            <div className="dashboard-form-actions">
              <button
                autoFocus
                className="dashboard-secondary-button"
                disabled={loggingOut}
                onClick={() => setLogoutConfirmationOpen(false)}
                type="button"
              >
                Cancel
              </button>
              <button
                className="dashboard-danger-button"
                disabled={loggingOut}
                onClick={() => void handleLogout()}
                type="button"
              >
                <LogOut size={15} />
                {loggingOut ? 'Signing out…' : 'Sign out'}
              </button>
            </div>
          </div>
        </DashboardModal>
      )}
    </div>
  )
}

function DashboardModal({
  title,
  description,
  onClose,
  closeDisabled = false,
  children,
}: {
  title: string
  description: string
  onClose: () => void
  closeDisabled?: boolean
  children: ReactNode
}) {
  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previousOverflow
    }
  }, [])

  return (
    <div
      className="dashboard-modal-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget && !closeDisabled) onClose()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !closeDisabled) onClose()
      }}
      role="presentation"
    >
      <section
        aria-labelledby="dashboard-modal-title"
        aria-modal="true"
        aria-describedby="dashboard-modal-description"
        className="dashboard-modal"
        role="dialog"
      >
        <header className="dashboard-modal-header">
          <div>
            <h2 id="dashboard-modal-title">{title}</h2>
            <p id="dashboard-modal-description">{description}</p>
          </div>
          <button
            aria-label="Close dialog"
            className="dashboard-modal-close"
            disabled={closeDisabled}
            onClick={onClose}
            type="button"
          >
            <X size={18} />
          </button>
        </header>
        {children}
      </section>
    </div>
  )
}

function renderTable(
  data: Row[],
  columns: string[],
  loading: boolean,
  emptyState = {
    title: 'Nothing here yet',
    description: 'New records will appear here when they are available to your account.',
  },
  EmptyIcon: LucideIcon = AlignLeft,
  renderAction?: (row: Row) => ReactNode,
) {
  if (loading) {
    return (
      <div className="table-loading" role="status">
        <span className="loading-spinner" />
        Loading records…
      </div>
    )
  }
  if (data.length === 0) {
    return (
      <div className="empty-state">
        <EmptyIcon size={25} />
        <strong>{emptyState.title}</strong>
        <span>{emptyState.description}</span>
      </div>
    )
  }
  return (
    <div className="responsive-table-wrap">
      <table className="dashboard-table">
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column}>{column.replaceAll('_', ' ')}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((row, index) => (
            <tr key={typeof row.id === 'string' ? row.id : `row-${index}`}>
              {columns.map((column) => {
                const value = row[column]
                const text = displayCell(value)
                const isStatus = column.includes('status')
                return (
                  <td key={column}>
                    {column === 'actions' && renderAction ? (
                      renderAction(row)
                    ) : isStatus ? (
                      <span className={`status-pill status-${text.toLowerCase()}`}>{text}</span>
                    ) : column === 'certificate_id' && typeof value === 'string' ? (
                      <Link className="dashboard-text-link" to={`/verify/${encodeURIComponent(value)}`}>
                        {value}
                      </Link>
                    ) : text}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function TeacherAssignmentManager({
  courses,
  teachers,
  onChanged,
}: {
  courses: CourseChoice[]
  teachers: TeacherChoice[]
  onChanged: () => void
}) {
  const [courseId, setCourseId] = useState('')
  const [teacherId, setTeacherId] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirmUnassign, setConfirmUnassign] = useState(false)

  const selectedCourse = courses.find((course) => course.id === courseId)

  async function assign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || !courseId || !teacherId) {
      setError('Choose a course and an approved teacher.')
      return
    }
    setSaving(true)
    setError('')
    setNotice('')
    const { data, error: updateError } = await supabase
      .from('courses')
      .update({ teacher_id: teacherId })
      .eq('id', courseId)
      .select('id')
      .maybeSingle()
    setSaving(false)
    if (updateError) {
      setError(updateError.message)
      return
    }
    if (!data) {
      setError('The course could not be updated.')
      return
    }
    setNotice('Course teacher assignment updated.')
    onChanged()
  }

  async function unassign() {
    if (!supabase || !courseId) return
    setSaving(true)
    setError('')
    setNotice('')
    const { data, error: updateError } = await supabase
      .from('courses')
      .update({ teacher_id: null })
      .eq('id', courseId)
      .select('id')
      .maybeSingle()
    setSaving(false)
    if (updateError) {
      setError(updateError.message)
      return
    }
    if (!data) {
      setError('The course could not be updated.')
      return
    }
    setConfirmUnassign(false)
    setTeacherId('')
    setNotice('Course teacher unassigned.')
    onChanged()
  }

  return (
    <>
      <form className="course-assignment-form" onSubmit={(event) => void assign(event)}>
        <div className="course-tool-heading">
          <strong>Assign or change course teacher</strong>
          <span>One approved teacher can be assigned to multiple courses.</span>
        </div>
        {error && <div className="notice notice-error" role="alert">{error}</div>}
        {notice && <div className="notice notice-success" role="status">{notice}</div>}
        <label>
          Course
          <select
            onChange={(event) => {
              const nextCourseId = event.target.value
              setCourseId(nextCourseId)
              setTeacherId(
                courses.find((course) => course.id === nextCourseId)?.teacher_id ?? '',
              )
            }}
            required
            value={courseId}
          >
            <option value="">Choose a course</option>
            {courses.map((course) => (
              <option key={course.id} value={course.id}>{course.title}</option>
            ))}
          </select>
        </label>
        <label>
          Approved teacher
          <select
            disabled={!courseId}
            onChange={(event) => setTeacherId(event.target.value)}
            required
            value={teacherId}
          >
            <option value="">Choose a teacher</option>
            {teachers.map((teacher) => (
              <option key={teacher.id} value={teacher.id}>
                {teacher.full_name}
                {teacher.unique_code ? ` · ${teacher.unique_code}` : ` · ${teacher.email}`}
              </option>
            ))}
          </select>
        </label>
        <div className="course-tool-actions">
          <button className="small-action" disabled={saving || !courseId || !teacherId} type="submit">
            <Users size={15} /> Assign teacher
          </button>
          <button
            className="small-action small-action-reject"
            disabled={saving || !courseId || !selectedCourse?.teacher_id}
            onClick={() => setConfirmUnassign(true)}
            type="button"
          >
            <X size={15} /> Unassign
          </button>
        </div>
      </form>
      {confirmUnassign && (
        <DashboardModal
          closeDisabled={saving}
          description="The course will remain available, but the current teacher will lose management access."
          onClose={() => setConfirmUnassign(false)}
          title="Unassign this course teacher?"
        >
          <div className="logout-confirmation">
            <p>Remove the teacher assignment from <strong>{selectedCourse?.title}</strong>?</p>
            <div className="dashboard-form-actions">
              <button
                className="dashboard-secondary-button"
                disabled={saving}
                onClick={() => setConfirmUnassign(false)}
                type="button"
              >
                Cancel
              </button>
              <button
                className="dashboard-danger-button"
                disabled={saving}
                onClick={() => void unassign()}
                type="button"
              >
                {saving ? 'Unassigning…' : 'Unassign teacher'}
              </button>
            </div>
          </div>
        </DashboardModal>
      )}
    </>
  )
}

type StudentChoice = {
  id: string
  full_name: string
  email: string
  unique_code: string | null
}

function CourseEnrollmentManager({
  adminId,
  courses,
  onChanged,
}: {
  adminId: string
  courses: CourseChoice[]
  onChanged: () => void
}) {
  const [courseId, setCourseId] = useState('')
  const [studentId, setStudentId] = useState('')
  const [students, setStudents] = useState<StudentChoice[]>([])
  const [enrolled, setEnrolled] = useState<Row[]>([])
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [removeTarget, setRemoveTarget] = useState<Row | null>(null)
  const [loadVersion, setLoadVersion] = useState(0)

  useEffect(() => {
    let active = true
    async function load() {
      if (!supabase || !courseId) {
        setStudents([])
        setEnrolled([])
        return
      }
      setLoading(true)
      setError('')
      const [studentResult, enrollmentResult] = await Promise.all([
        supabase
          .from('profiles')
          .select('id, full_name, email, unique_code')
          .eq('role', 'student')
          .eq('approval_status', 'approved')
          .order('full_name'),
        supabase
          .from('enrollments')
          .select('id, student_id, status, student:profiles!enrollments_student_id_fkey(full_name,email,unique_code)')
          .eq('course_id', courseId)
          .eq('status', 'approved'),
      ])
      if (!active) return
      if (studentResult.error) setError(studentResult.error.message)
      if (enrollmentResult.error) setError(enrollmentResult.error.message)
      const nextStudents = rowsFrom(studentResult.data).flatMap((row) =>
        typeof row.id === 'string' &&
        typeof row.full_name === 'string' &&
        typeof row.email === 'string' &&
        (typeof row.unique_code === 'string' || row.unique_code === null)
          ? [{
              id: row.id,
              full_name: row.full_name,
              email: row.email,
              unique_code: row.unique_code,
            }]
          : [],
      )
      setStudents(nextStudents)
      setEnrolled(rowsFrom(enrollmentResult.data))
      setLoading(false)
    }
    void load()
    return () => {
      active = false
    }
  }, [courseId, loadVersion])

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || !courseId || !studentId) {
      setError('Choose a course and approved student.')
      return
    }
    setSaving(true)
    setError('')
    setNotice('')
    const { error: insertError } = await supabase
      .from('enrollments')
      .insert({
        course_id: courseId,
        student_id: studentId,
        status: 'approved',
        reviewed_by: adminId,
        reviewed_at: new Date().toISOString(),
      })
    setSaving(false)
    if (insertError) {
      setError(insertError.code === '23505'
        ? 'This student is already enrolled in the course.'
        : insertError.message)
      return
    }
    setStudentId('')
    setNotice('Student added to the course.')
    setCourseId(courseId)
    onChanged()
    setLoadVersion((previous) => previous + 1)
  }

  async function remove() {
    if (!supabase || !removeTarget || typeof removeTarget.id !== 'string') return
    setSaving(true)
    setError('')
    setNotice('')
    const { error: deleteError } = await supabase
      .from('enrollments')
      .delete()
      .eq('id', removeTarget.id)
    setSaving(false)
    if (deleteError) {
      setError(deleteError.message)
      return
    }
    setRemoveTarget(null)
    setNotice('Student removed from the course.')
    onChanged()
    setLoadVersion((previous) => previous + 1)
  }

  const enrolledIds = new Set(enrolled.flatMap((row) =>
    typeof row.student_id === 'string' ? [row.student_id] : [],
  ))
  const availableStudents = students.filter((student) => !enrolledIds.has(student.id))

  return (
    <>
      <section className="course-enrollment-manager">
        <div className="course-tool-heading">
          <strong>Manage course students</strong>
          <span>Add or remove approved students from a single course.</span>
        </div>
        <form className="course-enrollment-form" onSubmit={(event) => void add(event)}>
          <label>
            Course
            <select
              onChange={(event) => {
                setCourseId(event.target.value)
                setStudentId('')
                setNotice('')
              }}
              required
              value={courseId}
            >
              <option value="">Choose a course</option>
              {courses.map((course) => (
                <option key={course.id} value={course.id}>{course.title}</option>
              ))}
            </select>
          </label>
          <label>
            Approved student
            <select
              disabled={!courseId || loading}
              onChange={(event) => setStudentId(event.target.value)}
              required
              value={studentId}
            >
              <option value="">
                {loading ? 'Loading students…' : 'Choose a student'}
              </option>
              {availableStudents.map((student) => (
                <option key={student.id} value={student.id}>
                  {student.full_name}
                  {student.unique_code ? ` · ${student.unique_code}` : ` · ${student.email}`}
                </option>
              ))}
            </select>
          </label>
          <button className="small-action" disabled={saving || !courseId || !studentId} type="submit">
            <Plus size={15} /> Add student
          </button>
        </form>
        {error && <div className="notice notice-error" role="alert">{error}</div>}
        {notice && <div className="notice notice-success" role="status">{notice}</div>}
        {courseId && (
          <div className="course-enrollment-list">
            {loading ? (
              <span>Loading enrolled students…</span>
            ) : enrolled.length === 0 ? (
              <span>No approved students in this course.</span>
            ) : enrolled.map((row) => (
              <article key={String(row.id)}>
                <div>
                  <strong>{displayCell(row.student)}</strong>
                  <span>{typeof row.student_id === 'string' ? row.student_id : ''}</span>
                </div>
                <button
                  className="small-action small-action-reject"
                  disabled={saving}
                  onClick={() => setRemoveTarget(row)}
                  type="button"
                >
                  <X size={14} /> Remove
                </button>
              </article>
            ))}
          </div>
        )}
      </section>
      {removeTarget && (
        <DashboardModal
          closeDisabled={saving}
          description="The student will lose access to this course's materials and assessments."
          onClose={() => setRemoveTarget(null)}
          title="Remove student from course?"
        >
          <div className="logout-confirmation">
            <p>Remove <strong>{displayCell(removeTarget.student)}</strong> from this course?</p>
            <div className="dashboard-form-actions">
              <button
                className="dashboard-secondary-button"
                disabled={saving}
                onClick={() => setRemoveTarget(null)}
                type="button"
              >
                Cancel
              </button>
              <button
                className="dashboard-danger-button"
                disabled={saving}
                onClick={() => void remove()}
                type="button"
              >
                {saving ? 'Removing…' : 'Remove student'}
              </button>
            </div>
          </div>
        </DashboardModal>
      )}
    </>
  )
}

function LessonCreator({
  courses,
  initialType,
  preselectedCourse,
  onCreated,
}: {
  courses: CourseChoice[]
  initialType: 'video' | 'coding' | 'reading'
  preselectedCourse: string
  onCreated: () => void
}) {
  const [courseId, setCourseId] = useState(preselectedCourse === 'all' ? '' : preselectedCourse)
  const [modules, setModules] = useState<Row[]>([])
  const [moduleId, setModuleId] = useState('')
  const [moduleTitle, setModuleTitle] = useState('')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [content, setContent] = useState('')
  const [videoUrl, setVideoUrl] = useState('')
  const [duration, setDuration] = useState('')
  const [material, setMaterial] = useState<File | null>(null)
  const [sourceCode, setSourceCode] = useState<File | null>(null)
  const [loadingModules, setLoadingModules] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    async function loadModules() {
      if (!supabase || !courseId) {
        setModules([])
        return
      }
      setLoadingModules(true)
      const { data, error: queryError } = await supabase
        .from('modules')
        .select('id, title, position')
        .eq('course_id', courseId)
        .order('position')
      if (!active) return
      setLoadingModules(false)
      if (queryError) {
        setError(queryError.message)
        return
      }
      setModules(rowsFrom(data))
    }
    void loadModules()
    return () => {
      active = false
    }
  }, [courseId])

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || !courseId) {
      setError('Choose an assigned course.')
      return
    }
    const client = supabase
    const fileError = [material, sourceCode]
      .filter((file): file is File => file !== null)
      .map((file) => validateUpload(file, 50 * 1024 * 1024))
      .find(Boolean)
    if (fileError) {
      setError(fileError)
      return
    }
    let validatedVideoUrl = ''
    if (initialType === 'video' && videoUrl.trim()) {
      try {
        const parsed = new URL(videoUrl.trim())
        if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error()
        validatedVideoUrl = parsed.toString()
      } catch {
        setError('Use a valid HTTPS or HTTP video URL.')
        return
      }
    }
    if (initialType === 'video' && !validatedVideoUrl && !material) {
      setError('Add a video URL or upload a video file.')
      return
    }

    setSaving(true)
    setError('')
    let createdModuleId: string | null = null
    const uploadedPaths: string[] = []
    try {
      let selectedModuleId = moduleId
      if (moduleId === 'new') {
        if (moduleTitle.trim().length < 2) {
          throw new Error('Enter a module title with at least 2 characters.')
        }
        const { data: moduleRow, error: moduleError } = await client
          .from('modules')
          .insert({
            course_id: courseId,
            title: moduleTitle.trim(),
            position: modules.length,
            is_published: true,
          })
          .select('id')
          .single()
        if (moduleError) throw moduleError
        selectedModuleId = moduleRow.id
        createdModuleId = moduleRow.id
      }
      if (!selectedModuleId) throw new Error('Choose or create a course module.')

      const uploadFile = async (file: File | null) => {
        if (!file) return null
        const path = `${courseId}/lessons/${crypto.randomUUID()}-${safeUploadName(file)}`
        const { error: uploadError } = await client.storage
          .from('course-materials')
          .upload(path, file, { contentType: file.type, upsert: false })
        if (uploadError) throw uploadError
        uploadedPaths.push(path)
        return path
      }
      const materialPath = await uploadFile(material)
      const sourceCodePath = await uploadFile(sourceCode)
      const { count, error: countError } = await client
        .from('lessons')
        .select('id', { count: 'exact', head: true })
        .eq('module_id', selectedModuleId)
      if (countError) throw countError
      const { error: lessonError } = await client.from('lessons').insert({
        module_id: selectedModuleId,
        title: title.trim(),
        description: description.trim(),
        content: content.trim(),
        lesson_type: initialType,
        video_url: validatedVideoUrl || null,
        material_path: materialPath,
        source_code_path: sourceCodePath,
        duration_minutes: duration ? Number(duration) : null,
        position: count ?? 0,
        is_published: true,
      })
      if (lessonError) throw lessonError

      setTitle('')
      setDescription('')
      setContent('')
      setVideoUrl('')
      setDuration('')
      setMaterial(null)
      setSourceCode(null)
      if (createdModuleId) {
        setModules((previous) => [
          ...previous,
          { id: createdModuleId, title: moduleTitle.trim(), position: previous.length },
        ])
      }
      setModuleId(selectedModuleId)
      setModuleTitle('')
      onCreated()
    } catch (createError) {
      const issues: string[] = [
        createError instanceof Error ? createError.message : 'Could not create this lesson.',
      ]
      if (uploadedPaths.length) {
        const { error: cleanupError } = await client.storage
          .from('course-materials')
          .remove(uploadedPaths)
        if (cleanupError) issues.push(`Uploaded-file cleanup failed: ${cleanupError.message}`)
      }
      if (createdModuleId) {
        const { error: cleanupError } = await client
          .from('modules')
          .delete()
          .eq('id', createdModuleId)
        if (cleanupError) issues.push(`Empty-module cleanup failed: ${cleanupError.message}`)
      }
      setError(issues.join(' '))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="dashboard-form assessment-creator" onSubmit={(event) => void create(event)}>
      <div className="dashboard-form-heading">
        <strong>Create a course lesson</strong>
        <span>Published immediately to students enrolled in the selected course.</span>
      </div>
      {error && <div className="notice notice-error" role="alert">{error}</div>}
      <label>
        Course
        <select onChange={(event) => {
          setCourseId(event.target.value)
          setModuleId('')
        }} required value={courseId}>
          <option value="">Choose an assigned course</option>
          {courses.map((course) => (
            <option key={course.id} value={course.id}>{course.title}</option>
          ))}
        </select>
      </label>
      <label>
        Module
        <select
          disabled={!courseId || loadingModules}
          onChange={(event) => setModuleId(event.target.value)}
          required
          value={moduleId}
        >
          <option value="">{loadingModules ? 'Loading modules…' : 'Choose a module'}</option>
          {modules.map((module) => (
            <option key={String(module.id)} value={String(module.id)}>{displayCell(module.title)}</option>
          ))}
          <option value="new">+ Create a new module</option>
        </select>
      </label>
      {moduleId === 'new' && (
        <label>
          New module title
          <input
            maxLength={160}
            minLength={2}
            onChange={(event) => setModuleTitle(event.target.value)}
            required
            value={moduleTitle}
          />
        </label>
      )}
      <label>
        Lesson title
        <input
          maxLength={160}
          onChange={(event) => setTitle(event.target.value)}
          required
          value={title}
        />
      </label>
      <label>
        Duration (minutes)
        <input
          min="0"
          onChange={(event) => setDuration(event.target.value)}
          type="number"
          value={duration}
        />
      </label>
      <label className="dashboard-form-wide">
        Description
        <textarea
          maxLength={3000}
          onChange={(event) => setDescription(event.target.value)}
          required
          rows={2}
          value={description}
        />
      </label>
      {initialType === 'video' && (
        <label className="dashboard-form-wide">
          Video URL (HTTPS preferred)
          <input
            onChange={(event) => setVideoUrl(event.target.value)}
            type="url"
            value={videoUrl}
          />
        </label>
      )}
      {initialType !== 'video' && (
        <label className="dashboard-form-wide">
          Lesson content
          <textarea
            maxLength={50000}
            onChange={(event) => setContent(event.target.value)}
            required
            rows={5}
            value={content}
          />
        </label>
      )}
      {initialType !== 'video' && (
        <label>
          Study material (optional, up to 50 MB)
          <input
            accept=".pdf,.doc,.docx,.ppt,.pptx,.txt,.md,.js,.ts,.tsx,.jsx,.json,.py,.html,.css,.zip,.jpg,.jpeg,.png"
            onChange={(event) => setMaterial(event.target.files?.[0] ?? null)}
            type="file"
          />
        </label>
      )}
      {initialType === 'coding' && (
        <label>
          Source code file (optional, up to 50 MB)
          <input
            accept=".js,.ts,.tsx,.jsx,.json,.py,.html,.css,.zip,.txt,.md"
            onChange={(event) => setSourceCode(event.target.files?.[0] ?? null)}
            type="file"
          />
        </label>
      )}
      {initialType === 'video' && (
        <label>
          Upload video (optional, up to 50 MB)
          <input
            accept=".mp4"
            onChange={(event) => setMaterial(event.target.files?.[0] ?? null)}
            type="file"
          />
        </label>
      )}
      <button className="dashboard-primary-button" disabled={saving || courses.length === 0} type="submit">
        {saving ? 'Publishing…' : 'Publish lesson'}
      </button>
    </form>
  )
}

function LessonCard({ row, studentId }: { row: Row; studentId: string }) {
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [completed, setCompleted] = useState(row.is_completed === true)
  const module = isRow(row.module) ? row.module : {}
  const course = isRow(module.course) ? module.course : {}
  const videoUrl = typeof row.video_url === 'string' ? row.video_url : ''
  let safeVideoUrl = ''
  try {
    const parsed = new URL(videoUrl)
    if (['http:', 'https:'].includes(parsed.protocol)) safeVideoUrl = parsed.toString()
  } catch {
    safeVideoUrl = ''
  }

  async function download(path: string) {
    if (!supabase) return
    const { data, error: linkError } = await supabase.storage
      .from('course-materials')
      .createSignedUrl(path, 60)
    if (linkError) {
      setError(linkError.message)
      return
    }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer')
  }

  async function markComplete() {
    if (!supabase) return
    setSaving(true)
    setError('')
    const { error: progressError } = await supabase
      .from('lesson_progress')
      .upsert({
        lesson_id: String(row.id),
        student_id: studentId,
        completed_at: new Date().toISOString(),
        last_viewed_at: new Date().toISOString(),
      })
    setSaving(false)
    if (progressError) {
      setError(progressError.message)
      return
    }
    setCompleted(true)
  }

  return (
    <article className="student-work-card">
      <div className="student-work-heading">
        <div>
          <span className="course-category-label">{displayCell(course.title)} · {displayCell(row.lesson_type)}</span>
          <h3>{displayCell(row.title)}</h3>
        </div>
        {completed && <span className="status-pill status-approved">Completed</span>}
      </div>
      <p>{displayCell(row.description)}</p>
      {typeof row.content === 'string' && row.content && (
        <pre className="lesson-content">{row.content}</pre>
      )}
      <div className="student-work-meta">
        {typeof row.duration_minutes === 'number' && <span>{row.duration_minutes} minutes</span>}
        <span>{displayCell(module.title)}</span>
      </div>
      <div className="submission-file-links">
        {safeVideoUrl && (
          <a className="dashboard-text-link" href={safeVideoUrl} rel="noreferrer" target="_blank">
            <Video size={15} /> Open video lesson
          </a>
        )}
        {typeof row.material_path === 'string' && (
          <LessonDownloadButton
            path={row.material_path}
            label="Download study material"
            icon="download"
            onDownload={download}
          />
        )}
        {typeof row.source_code_path === 'string' && (
          <LessonDownloadButton
            path={row.source_code_path}
            label="Download source code"
            icon="code"
            onDownload={download}
          />
        )}
      </div>
      {error && <div className="notice notice-error" role="alert">{error}</div>}
      {!completed && (
        <button className="dashboard-primary-button" disabled={saving} onClick={() => void markComplete()} type="button">
          {saving ? 'Saving…' : 'Mark lesson complete'}
        </button>
      )}
    </article>
  )
}

function LessonDownloadButton({
  path,
  label,
  icon,
  onDownload,
}: {
  path: string
  label: string
  icon: 'download' | 'code'
  onDownload: (path: string) => void
}) {
  const Icon = icon === 'code' ? Code2 : ArrowDownToLine
  return (
    <button className="dashboard-text-link" onClick={() => onDownload(path)} type="button">
      <Icon size={15} /> {label}
    </button>
  )
}

const uploadTypes = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/zip',
  'text/plain',
  'text/markdown',
  'text/javascript',
  'application/javascript',
  'application/json',
  'text/x-python',
  'text/html',
  'text/css',
  'image/jpeg',
  'image/png',
  'video/mp4',
])

function safeUploadName(file: File) {
  return file.name.replace(/[^\w.-]+/g, '_').slice(-120) || 'upload'
}

function validateUpload(file: File, maxBytes: number) {
  if (file.size <= 0 || file.size > maxBytes) {
    return `Choose a non-empty file no larger than ${Math.floor(maxBytes / (1024 * 1024))} MB.`
  }
  if (!uploadTypes.has(file.type)) {
    return 'This file type is not supported. Choose a document, source file, ZIP, image, or MP4 video.'
  }
  return ''
}

function AssessmentCreator({
  kind,
  courses,
  preselectedCourse,
  teacherId,
  onCreated,
}: {
  kind: 'assignment' | 'project'
  courses: CourseChoice[]
  preselectedCourse: string
  teacherId: string
  onCreated: () => void
}) {
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [courseId, setCourseId] = useState(preselectedCourse === 'all' ? '' : preselectedCourse)
  const [dueAt, setDueAt] = useState('')
  const [totalMarks, setTotalMarks] = useState('100')
  const [instructions, setInstructions] = useState<File | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || !courseId) {
      setError('Choose a course assigned to you.')
      return
    }
    const marks = Number(totalMarks)
    if (!Number.isFinite(marks) || marks <= 0) {
      setError('Total marks must be greater than zero.')
      return
    }
    const fileError = instructions ? validateUpload(instructions, 50 * 1024 * 1024) : ''
    if (fileError) {
      setError(fileError)
      return
    }

    setSaving(true)
    setError('')
    let instructionPath: string | null = null
    try {
      if (instructions) {
        instructionPath = `${courseId}/instructions/${crypto.randomUUID()}-${safeUploadName(instructions)}`
        const { error: uploadError } = await supabase.storage
          .from('course-materials')
          .upload(instructionPath, instructions, {
            contentType: instructions.type,
            upsert: false,
          })
        if (uploadError) throw uploadError
      }

      const payload = {
        course_id: courseId,
        title: title.trim(),
        description: description.trim(),
        instructions_path: instructionPath,
        due_at: dueAt ? new Date(dueAt).toISOString() : null,
        total_marks: marks,
        status: 'published' as const,
        created_by: teacherId,
      }
      const { error: insertError } = kind === 'assignment'
        ? await supabase.from('assignments').insert(payload)
        : await supabase.from('projects').insert(payload)
      if (insertError) {
        if (instructionPath) {
          const { error: cleanupError } = await supabase.storage
            .from('course-materials')
            .remove([instructionPath])
          if (cleanupError) {
            throw new Error(`${insertError.message} Instructions upload cleanup failed: ${cleanupError.message}`)
          }
        }
        throw insertError
      }
      setTitle('')
      setDescription('')
      setDueAt('')
      setTotalMarks('100')
      setInstructions(null)
      onCreated()
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : 'Could not create this item.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="dashboard-form assessment-creator" onSubmit={(event) => void create(event)}>
      <div className="dashboard-form-heading">
        <strong>Create {kind}</strong>
        <span>Published immediately for approved students enrolled in the course.</span>
      </div>
      {error && <div className="notice notice-error" role="alert">{error}</div>}
      <label>
        Course
        <select
          onChange={(event) => setCourseId(event.target.value)}
          required
          value={courseId}
        >
          <option value="">Choose an assigned course</option>
          {courses.map((course) => (
            <option key={course.id} value={course.id}>{course.title}</option>
          ))}
        </select>
      </label>
      <label>
        Title
        <input
          maxLength={160}
          onChange={(event) => setTitle(event.target.value)}
          required
          value={title}
        />
      </label>
      <label className="dashboard-form-wide">
        Description and instructions
        <textarea
          maxLength={10000}
          onChange={(event) => setDescription(event.target.value)}
          required
          rows={3}
          value={description}
        />
      </label>
      <label>
        Deadline
        <input
          onChange={(event) => setDueAt(event.target.value)}
          type="datetime-local"
          value={dueAt}
        />
      </label>
      <label>
        Total marks
        <input
          max="100000"
          min="0.01"
          onChange={(event) => setTotalMarks(event.target.value)}
          required
          step="0.01"
          type="number"
          value={totalMarks}
        />
      </label>
      <label className="dashboard-form-wide">
        Instructions attachment (optional, up to 50 MB)
        <input
          accept=".pdf,.doc,.docx,.ppt,.pptx,.txt,.md,.js,.ts,.tsx,.jsx,.json,.py,.html,.css,.zip,.jpg,.jpeg,.png,.mp4"
          onChange={(event) => setInstructions(event.target.files?.[0] ?? null)}
          type="file"
        />
      </label>
      <button className="dashboard-primary-button" disabled={saving || courses.length === 0} type="submit">
        {saving ? 'Publishing…' : `Publish ${kind}`}
      </button>
    </form>
  )
}

function StudentWorkCard({
  row,
  studentId,
  kind,
  onSubmitted,
}: {
  row: Row
  studentId: string
  kind: 'assignment' | 'project'
  onSubmitted: () => void
}) {
  const [file, setFile] = useState<File | null>(null)
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const submission = isRow(row.submission) ? row.submission : null
  const submissionStatus = typeof submission?.status === 'string' ? submission.status : ''
  const canSubmit = !submissionStatus || submissionStatus === 'draft' || submissionStatus === 'returned'
  const id = String(row.id)
  const courseId = String(row.course_id)

  async function downloadInstructions() {
    if (!supabase || typeof row.instructions_path !== 'string') return
    const { data, error: linkError } = await supabase.storage
      .from('course-materials')
      .createSignedUrl(row.instructions_path, 60)
    if (linkError) {
      setError(linkError.message)
      return
    }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer')
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || !file) {
      setError('Choose a file to submit.')
      return
    }
    const fileError = validateUpload(file, 100 * 1024 * 1024)
    if (fileError) {
      setError(fileError)
      return
    }
    setSaving(true)
    setError('')
    const path = `${studentId}/${courseId}/${crypto.randomUUID()}-${safeUploadName(file)}`
    const { error: uploadError } = await supabase.storage
      .from('submissions')
      .upload(path, file, { contentType: file.type, upsert: false })
    if (uploadError) {
      setSaving(false)
      setError(uploadError.message)
      return
    }

    const previousPaths = Array.isArray(submission?.file_paths)
      ? submission.file_paths.filter((entry): entry is string => typeof entry === 'string')
      : []
    const fields = kind === 'assignment'
      ? { text_response: text.trim(), file_paths: [path], status: 'submitted' as const }
      : { description: text.trim(), file_paths: [path], status: 'submitted' as const }
    const existingId = typeof submission?.id === 'string' ? submission.id : null
    const saveResult = existingId
      ? kind === 'assignment'
        ? await supabase.from('submissions').update(fields).eq('id', existingId)
        : await supabase.from('project_submissions').update(fields).eq('id', existingId)
      : kind === 'assignment'
        ? await supabase.from('submissions').insert({
            ...fields,
            assignment_id: id,
            student_id: studentId,
          })
        : await supabase.from('project_submissions').insert({
            ...fields,
            project_id: id,
            student_id: studentId,
          })

    if (saveResult.error) {
      const { error: cleanupError } = await supabase.storage.from('submissions').remove([path])
      setSaving(false)
      setError(cleanupError
        ? `${saveResult.error.message} Uploaded-file cleanup failed: ${cleanupError.message}`
        : saveResult.error.message)
      return
    }

    if (previousPaths.length) {
      const { error: cleanupError } = await supabase.storage.from('submissions').remove(previousPaths)
      if (cleanupError) {
        setError(`Submission saved, but the previous upload could not be removed: ${cleanupError.message}`)
      }
    }
    setSaving(false)
    setFile(null)
    setText('')
    onSubmitted()
  }

  return (
    <article className="student-work-card">
      <div className="student-work-heading">
        <div>
          <span className="course-category-label">{displayCell(row.course)}</span>
          <h3>{displayCell(row.title)}</h3>
        </div>
        <span className={`status-pill status-${submissionStatus || displayCell(row.status)}`}>
          {submissionStatus || `Due ${displayCell(row.due_at)}`}
        </span>
      </div>
      <p>{displayCell(row.description)}</p>
      <div className="student-work-meta">
        <span>{displayCell(row.total_marks)} marks</span>
        {typeof row.due_at === 'string' && (
          <span>Deadline: {displayCell(row.due_at)}</span>
        )}
        {submission?.score !== null && submission?.score !== undefined && (
          <span>Score: {displayCell(submission.score)}</span>
        )}
      </div>
      {typeof row.instructions_path === 'string' && (
        <button className="dashboard-text-link" onClick={() => void downloadInstructions()} type="button">
          <ArrowDownToLine size={15} /> Download instructions
        </button>
      )}
      {typeof submission?.feedback === 'string' && submission.feedback && (
        <div className="audit-note">Teacher feedback: {submission.feedback}</div>
      )}
      {error && <div className="notice notice-error" role="alert">{error}</div>}
      {canSubmit ? (
        <form className="student-submit-form" onSubmit={(event) => void submit(event)}>
          <label>
            {kind === 'assignment' ? 'Response (optional)' : 'Project notes (optional)'}
            <textarea
              maxLength={10000}
              onChange={(event) => setText(event.target.value)}
              rows={2}
              value={text}
            />
          </label>
          <label>
            Upload your work (up to 100 MB)
            <input
              accept=".pdf,.doc,.docx,.ppt,.pptx,.txt,.md,.js,.ts,.tsx,.jsx,.json,.py,.html,.css,.zip,.jpg,.jpeg,.png,.mp4"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              required
              type="file"
            />
          </label>
          <button className="dashboard-primary-button" disabled={saving} type="submit">
            {saving ? 'Submitting…' : submissionStatus === 'returned' ? 'Resubmit work' : 'Submit work'}
          </button>
        </form>
      ) : (
        <p className="student-submission-locked">
          This work has been submitted and is awaiting review or has been graded.
        </p>
      )}
    </article>
  )
}

function SubmissionReviewCard({
  row,
  onGraded,
}: {
  row: Row
  onGraded: () => void
}) {
  const { profile } = useAuth()
  const [score, setScore] = useState(typeof row.score === 'number' ? String(row.score) : '')
  const [feedback, setFeedback] = useState(typeof row.feedback === 'string' ? row.feedback : '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const isProject = row.submission_type === 'project'
  const assessment = isProject
    ? isRow(row.project) ? row.project : {}
    : isRow(row.assignment) ? row.assignment : {}
  const student = isRow(row.student) ? row.student : {}

  async function grade(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || !profile) return
    const marks = Number(score)
    const maxMarks = Number(assessment.total_marks)
    if (!Number.isFinite(marks) || marks < 0 || marks > maxMarks) {
      setError(`Enter a mark between 0 and ${maxMarks}.`)
      return
    }
    setSaving(true)
    setError('')
    const update = {
        score: marks,
        feedback: feedback.trim() || null,
        graded_by: profile.id,
        graded_at: new Date().toISOString(),
        status: 'graded',
      } as const
    const { error: updateError } = isProject
      ? await supabase.from('project_submissions').update(update).eq('id', String(row.id))
      : await supabase.from('submissions').update(update).eq('id', String(row.id))
    setSaving(false)
    if (updateError) {
      setError(updateError.message)
      return
    }
    onGraded()
  }

  async function download(path: string) {
    if (!supabase) return
    const { data, error: linkError } = await supabase.storage
      .from('submissions')
      .createSignedUrl(path, 60)
    if (linkError) {
      setError(linkError.message)
      return
    }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer')
  }

  const files = Array.isArray(row.file_paths)
    ? row.file_paths.filter((path): path is string => typeof path === 'string')
    : []
  return (
    <article className="student-work-card">
      <div className="student-work-heading">
        <div>
          <span className="course-category-label">{displayCell(assessment.course)}</span>
          <h3>{displayCell(assessment.title)} · {isProject ? 'Project' : 'Assignment'}</h3>
          <span>{displayCell(student.full_name)} · {displayCell(student.email)}</span>
        </div>
        <span className={`status-pill status-${displayCell(row.status)}`}>
          {displayCell(row.status)}
        </span>
      </div>
      <p>{displayCell(isProject ? row.description : row.text_response)}</p>
      <div className="submission-file-links">
        {files.map((path) => (
          <button className="dashboard-text-link" key={path} onClick={() => void download(path)} type="button">
            <ArrowDownToLine size={15} /> Download submission
          </button>
        ))}
      </div>
      {error && <div className="notice notice-error" role="alert">{error}</div>}
      <form className="submission-grade-form" onSubmit={(event) => void grade(event)}>
        <label>
          Marks (out of {displayCell(assessment.total_marks)})
          <input
            max={Number(assessment.total_marks)}
            min="0"
            onChange={(event) => setScore(event.target.value)}
            required
            step="0.01"
            type="number"
            value={score}
          />
        </label>
        <label>
          Feedback
          <textarea
            maxLength={10000}
            onChange={(event) => setFeedback(event.target.value)}
            rows={2}
            value={feedback}
          />
        </label>
        <button className="dashboard-primary-button" disabled={saving} type="submit">
          {saving ? 'Saving…' : 'Save grade'}
        </button>
      </form>
    </article>
  )
}

function CertificateAdminPanel({
  courses,
  preselectedCourse,
  rows,
  adminId,
  onChanged,
}: {
  courses: CourseChoice[]
  preselectedCourse: string
  rows: Row[]
  adminId: string
  onChanged: () => void
}) {
  const [courseId, setCourseId] = useState('')
  const [students, setStudents] = useState<Row[]>([])
  const [studentId, setStudentId] = useState('')
  const [completionDate, setCompletionDate] = useState(() => localDateInputValue())
  const [completionConfirmed, setCompletionConfirmed] = useState(false)
  const [instituteName, setInstituteName] = useState('Innovexa Technologies')
  const [signatureName, setSignatureName] = useState('Authorized Signatory')
  const [loadingStudents, setLoadingStudents] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const selectedCourseId = preselectedCourse !== 'all'
    ? preselectedCourse
    : courses.some((course) => course.id === courseId)
      ? courseId
      : ''

  useEffect(() => {
    let active = true
    async function loadEligibleStudents() {
      if (!supabase || !selectedCourseId) {
        setStudents([])
        setStudentId('')
        setCompletionConfirmed(false)
        setError('')
        return
      }
      setStudents([])
      setStudentId('')
      setCompletionConfirmed(false)
      setError('')
      setLoadingStudents(true)
      const { data, error: queryError } = await supabase
        .from('enrollments')
        .select('student_id, student:profiles!enrollments_student_id_fkey(id, full_name, email, role, approval_status, unique_code)')
        .eq('course_id', selectedCourseId)
        .eq('status', 'approved')
      if (!active) return
      setLoadingStudents(false)
      if (queryError) {
        setError(queryError.message)
        return
      }
      const eligible = rowsFrom(data).flatMap((enrollment) => {
        const student = isRow(enrollment.student) ? enrollment.student : null
        return student?.role === 'student' && student.approval_status === 'approved'
          ? [student]
          : []
      })
      setStudents(eligible)
      setStudentId('')
    }
    void loadEligibleStudents()
    return () => {
      active = false
    }
  }, [selectedCourseId])

  async function issue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || !selectedCourseId || !studentId) {
      setError('Choose a course and an eligible student.')
      return
    }
    if (!completionConfirmed) {
      setError('Confirm that the learner has completed the course before issuing a certificate.')
      return
    }
    if (completionDate > localDateInputValue()) {
      setError('The completion date cannot be in the future.')
      return
    }
    if (!instituteName.trim() || !signatureName.trim()) {
      setError('Enter the institute name and authorized signatory.')
      return
    }
    if (!students.some((student) => student.id === studentId)) {
      setError('The selected learner is no longer eligible for this course.')
      return
    }
    setSaving(true)
    setError('')
    setNotice('')
    const { data, error: issueError } = await supabase
      .from('certificates')
      .insert({
        course_id: selectedCourseId,
        student_id: studentId,
        completion_date: completionDate,
        institute_name: instituteName.trim(),
        signature_name: signatureName.trim(),
        completion_confirmed_by: adminId,
        issued_by: adminId,
      })
      .select('certificate_id')
      .single()
    setSaving(false)
    if (issueError) {
      setError(
        issueError.code === '23505'
          ? 'This student already has a certificate for that course.'
          : issueError.message,
      )
      return
    }
    setNotice(`Certificate ${data.certificate_id} issued.`)
    setStudentId('')
    setCompletionConfirmed(false)
    onChanged()
  }

  return (
    <div className="certificate-admin">
      <div className="certificate-issue-layout">
        <form className="dashboard-form certificate-issue-form" onSubmit={(event) => void issue(event)}>
          <div className="dashboard-form-heading">
            <strong>Issue a completion certificate</strong>
            <span>Select an approved learner with an approved course enrollment, then confirm completion.</span>
          </div>
          {error && <div className="notice notice-error certificate-form-notice" role="alert">{error}</div>}
          {notice && <div className="notice notice-success certificate-form-notice" role="status">{notice}</div>}
          <label>
            Course
            <select
              onChange={(event) => {
                setCourseId(event.target.value)
                setError('')
              }}
              required
              value={selectedCourseId}
            >
              <option value="">Choose a course</option>
              {courses.map((course) => (
                <option key={course.id} value={course.id}>{course.title}</option>
              ))}
            </select>
          </label>
          <label>
            Eligible learner
            <select
              disabled={!selectedCourseId || loadingStudents}
              onChange={(event) => {
                setStudentId(event.target.value)
                setError('')
              }}
              required
              value={studentId}
            >
              <option value="">
                {loadingStudents ? 'Loading eligible learners…' : 'Choose a learner'}
              </option>
              {students.map((student) => (
                <option key={String(student.id)} value={String(student.id)}>
                  {displayCell(student.full_name)} · {displayCell(student.email)}
                  {typeof student.unique_code === 'string' ? ` · ${student.unique_code}` : ''}
                </option>
              ))}
            </select>
            {selectedCourseId && !loadingStudents && students.length === 0 && (
              <small className="certificate-field-hint">
                No approved learners with approved enrollment were found for this course.
              </small>
            )}
          </label>
          <label>
            Completion date
            <input
              max={localDateInputValue()}
              onChange={(event) => {
                setCompletionDate(event.target.value)
                setError('')
              }}
              required
              type="date"
              value={completionDate}
            />
          </label>
          <label>
            Institute name
            <input
              maxLength={160}
              onChange={(event) => setInstituteName(event.target.value)}
              required
              value={instituteName}
            />
          </label>
          <label className="certificate-signature-field">
            Authorized signatory
            <input
              maxLength={120}
              onChange={(event) => setSignatureName(event.target.value)}
              required
              value={signatureName}
            />
          </label>
          <label className="certificate-confirmation">
            <input
              checked={completionConfirmed}
              onChange={(event) => {
                setCompletionConfirmed(event.target.checked)
                setError('')
              }}
              type="checkbox"
            />
            <span>I confirm this learner has completed the course requirements.</span>
          </label>
          <button
            className="dashboard-primary-button certificate-issue-button"
            disabled={saving || loadingStudents || students.length === 0 || !completionConfirmed}
            type="submit"
          >
            <Award size={16} />
            {saving ? 'Issuing certificate…' : 'Issue certificate'}
          </button>
        </form>
        <aside className="certificate-issue-aside">
          <span className="metric-icon metric-teal"><ShieldCheck size={20} /></span>
          <h3>Verified, traceable awards</h3>
          <p>Each certificate receives a unique ID and a QR code linked to its public verification record.</p>
          <ul>
            <li>Only approved, enrolled learners can be selected.</li>
            <li>One certificate is issued per learner and course.</li>
            <li>Revoked certificates fail public verification.</li>
          </ul>
        </aside>
      </div>
      <div className="certificate-admin-list">
        <div className="certificate-register-heading">
          <div>
            <h3>Certificate register</h3>
            <p>Review issued certificates, verification links, and current status.</p>
          </div>
          <span>{rows.length} {rows.length === 1 ? 'record' : 'records'}</span>
        </div>
        {rows.length === 0 ? (
          <div className="empty-state">
            <Award size={24} />
            <strong>No certificates issued</strong>
            <span>After a certificate is issued, it will appear here with its verification status.</span>
          </div>
        ) : rows.map((row) => (
          <article className="certificate-record-card" key={String(row.id)}>
            <div className="certificate-record-heading">
              <span className="metric-icon metric-teal"><Award size={19} /></span>
              <div>
                <span className="course-category-label">{displayCell(row.course)}</span>
                <h4>{displayCell(row.student)}</h4>
                <span className="certificate-record-id">{displayCell(row.certificate_id)}</span>
              </div>
              <span className={`status-pill status-${displayCell(row.status)}`}>
                {displayCell(row.status)}
              </span>
            </div>
            <dl className="certificate-record-details">
              <div><dt>Completed</dt><dd>{formatDateValue(row.completion_date)}</dd></div>
              <div><dt>Issued</dt><dd>{formatDateValue(row.issued_at)}</dd></div>
              <div><dt>Completion confirmed</dt><dd>{formatDateValue(row.completion_confirmed_at)}</dd></div>
            </dl>
            <div className="certificate-row-actions">
              <CertificateDownloadButton row={row} />
              <Link
                className="dashboard-text-link"
                to={`/verify/${encodeURIComponent(String(row.certificate_id))}`}
                target="_blank"
              >
                <ShieldCheck size={15} /> Public verification
              </Link>
            </div>
            {row.status === 'active' && (
              <RevokeCertificateForm
                certificateId={String(row.id)}
                adminId={adminId}
                onRevoked={onChanged}
              />
            )}
            {typeof row.revoke_reason === 'string' && row.revoke_reason && (
              <p className="student-submission-locked">Revocation reason: {row.revoke_reason}</p>
            )}
          </article>
        ))}
      </div>
    </div>
  )
}

function RevokeCertificateForm({
  certificateId,
  adminId,
  onRevoked,
}: {
  certificateId: string
  adminId: string
  onRevoked: () => void
}) {
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)

  async function revoke() {
    if (!supabase) return
    setSaving(true)
    setError('')
    const { data, error: updateError } = await supabase
      .from('certificates')
      .update({
        status: 'revoked',
        revoked_at: new Date().toISOString(),
        revoked_by: adminId,
        revoke_reason: reason.trim(),
      })
      .eq('id', certificateId)
      .eq('status', 'active')
      .select('id')
      .maybeSingle()
    setSaving(false)
    if (updateError) {
      setError(updateError.message)
      return
    }
    if (!data) {
      setError('This certificate is no longer active. Refresh the register and try again.')
      return
    }
    onRevoked()
  }

  return (
    <form
      className="certificate-revoke-form"
      onSubmit={(event) => {
        event.preventDefault()
        setError('')
        setConfirming(true)
      }}
    >
      <label>
        Revocation reason
        <input
          maxLength={500}
          minLength={3}
          onChange={(event) => {
            setReason(event.target.value)
            setConfirming(false)
          }}
          required
          value={reason}
        />
      </label>
      {!confirming ? (
        <button className="small-action small-action-reject" disabled={saving} type="submit">
          Review revocation
        </button>
      ) : (
        <div className="certificate-revoke-confirmation">
          <p>Revocation is permanent. This certificate cannot be reissued for this learner and course.</p>
          <button
            className="small-action"
            disabled={saving}
            onClick={() => setConfirming(false)}
            type="button"
          >
            Cancel
          </button>
          <button
            className="small-action small-action-reject"
            disabled={saving}
            onClick={() => void revoke()}
            type="button"
          >
            {saving ? 'Revoking…' : 'Confirm revocation'}
          </button>
        </div>
      )}
      {error && <div className="notice notice-error" role="alert">{error}</div>}
    </form>
  )
}

function CertificateCard({
  row,
  studentName,
  studentCode,
}: {
  row: Row
  studentName: string
  studentCode: string | null
}) {
  return (
    <article className="certificate-student-card">
      <div className="certificate-student-card-top">
        <span className="metric-icon metric-teal"><Award size={20} /></span>
        <span className={`status-pill status-${displayCell(row.status)}`}>{displayCell(row.status)}</span>
      </div>
      <span className="certificate-card-label">Course completion</span>
      <h3>{displayCell(row.course)}</h3>
      <p className="certificate-recipient">Awarded to {studentName}</p>
      <dl className="certificate-record-details">
        <div><dt>Certificate ID</dt><dd>{displayCell(row.certificate_id)}</dd></div>
        {studentCode && <div><dt>Student ID</dt><dd>{studentCode}</dd></div>}
        <div><dt>Completed</dt><dd>{formatDateValue(row.completion_date)}</dd></div>
        <div><dt>Issued</dt><dd>{formatDateValue(row.issued_at)}</dd></div>
      </dl>
      {row.status === 'active' ? (
        <CertificateDownloadButton row={row} studentName={studentName} studentCode={studentCode} />
      ) : (
        <p className="certificate-revoked-note">This certificate has been revoked and is not valid.</p>
      )}
      <Link
        className="dashboard-secondary-button certificate-verify-link"
        to={`/verify/${encodeURIComponent(String(row.certificate_id))}`}
        target="_blank"
        rel="noreferrer"
      >
        <ShieldCheck size={15} /> Verify certificate
      </Link>
    </article>
  )
}

function CertificateDownloadButton({
  row,
  studentName: studentNameOverride,
  studentCode: studentCodeOverride,
}: {
  row: Row
  studentName?: string
  studentCode?: string | null
}) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function download() {
    if (row.status !== 'active') {
      setError('Revoked certificates cannot be downloaded as valid certificates.')
      return
    }
    const course = isRow(row.course) ? row.course : {}
    const student = isRow(row.student) ? row.student : {}
    const certificateId = displayCell(row.certificate_id)
    const completionDate = displayCell(row.completion_date)
    const instituteName = displayCell(row.institute_name)
    const signatureName = displayCell(row.signature_name)
    const studentName = studentNameOverride ?? displayCell(student.full_name)
    const studentCode = studentCodeOverride ?? (typeof student.unique_code === 'string' ? student.unique_code : null)
    const courseName = displayCell(course.title)
    if ([certificateId, completionDate, instituteName, signatureName, studentName, courseName].includes('—')) {
      setError('Certificate data is incomplete; contact the institute administrator.')
      return
    }
    setSaving(true)
    setError('')
    try {
      const [{ jsPDF }, QRCode] = await Promise.all([
        import('jspdf'),
        import('qrcode'),
      ])
      const verificationUrl = `${window.location.origin}/verify/${encodeURIComponent(certificateId)}`
      const qrCode = await QRCode.toDataURL(verificationUrl, {
        errorCorrectionLevel: 'M',
        margin: 1,
        width: 256,
        color: { dark: '#102943', light: '#ffffff' },
      })
      const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
      pdf.setProperties({
        title: `Certificate of Completion - ${studentName}`,
        subject: `${courseName} certificate`,
        author: instituteName,
        creator: 'INNOVEXA.LMS',
      })
      pdf.setFillColor(246, 250, 251)
      pdf.rect(0, 0, 297, 210, 'F')
      pdf.setDrawColor(10, 35, 58)
      pdf.setLineWidth(1.2)
      pdf.rect(9, 9, 279, 192)
      pdf.setDrawColor(19, 145, 139)
      pdf.setLineWidth(0.55)
      pdf.rect(13, 13, 271, 184)
      pdf.addImage(logoDataUrl, 'JPEG', 22, 21, 24, 24)
      pdf.setTextColor(10, 35, 58)
      pdf.setFont('helvetica', 'bold')
      pdf.setFontSize(15)
      pdf.text(instituteName, 148.5, 31, { align: 'center' })
      pdf.setFont('helvetica', 'normal')
      pdf.setTextColor(78, 104, 123)
      pdf.setFontSize(8)
      pdf.text('LEARN  ·  GROW  ·  INNOVATE', 148.5, 39, { align: 'center' })
      pdf.setTextColor(10, 35, 58)
      pdf.setFont('helvetica', 'bold')
      pdf.setFontSize(24)
      pdf.text('CERTIFICATE OF COMPLETION', 148.5, 66, { align: 'center' })
      pdf.setDrawColor(19, 145, 139)
      pdf.setLineWidth(1)
      pdf.line(118, 72, 179, 72)
      pdf.setFont('helvetica', 'normal')
      pdf.setTextColor(78, 104, 123)
      pdf.setFontSize(12)
      pdf.text('This certificate is proudly presented to', 148.5, 86, { align: 'center' })

      pdf.setFont('helvetica', 'bold')
      let studentFontSize = 25
      let studentLines = pdf.splitTextToSize(studentName, 225)
      while (studentLines.length > 2 && studentFontSize > 16) {
        studentFontSize -= 1
        pdf.setFontSize(studentFontSize)
        studentLines = pdf.splitTextToSize(studentName, 225)
      }
      pdf.setFont('helvetica', 'bold')
      pdf.setTextColor(10, 35, 58)
      pdf.setFontSize(studentFontSize)
      const studentY = 103
      pdf.text(studentLines, 148.5, studentY, {
        align: 'center',
        lineHeightFactor: 1.08,
      })
      const afterStudentY = studentY + studentLines.length * studentFontSize * 0.45
      const courseLeadY = afterStudentY + 7
      pdf.setFont('helvetica', 'italic')
      pdf.setTextColor(78, 104, 123)
      pdf.setFont('helvetica', 'normal')
      pdf.setFontSize(11)
      pdf.text('for successfully completing the course', 148.5, courseLeadY, {
        align: 'center',
      })

      pdf.setFont('helvetica', 'bold')
      let courseFontSize = 18
      let courseLines = pdf.splitTextToSize(courseName, 220)
      while (courseLines.length > 2 && courseFontSize > 13) {
        courseFontSize -= 1
        pdf.setFontSize(courseFontSize)
        courseLines = pdf.splitTextToSize(courseName, 220)
      }
      pdf.setFont('helvetica', 'bold')
      pdf.setTextColor(19, 120, 116)
      pdf.setFontSize(courseFontSize)
      const courseY = courseLeadY + 12
      pdf.text(courseLines, 148.5, courseY, {
        align: 'center',
        lineHeightFactor: 1.08,
      })
      const completionY = courseY + courseLines.length * courseFontSize * 0.45 + 4
      pdf.setFont('helvetica', 'normal')
      pdf.setTextColor(78, 104, 123)
      pdf.setFontSize(10)
      pdf.text(`Completed on ${formatDateValue(completionDate)}`, 148.5, completionY, {
        align: 'center',
      })

      pdf.setDrawColor(126, 151, 164)
      pdf.setLineWidth(0.35)
      pdf.line(30, 177, 83, 177)
      pdf.setFont('helvetica', 'bold')
      pdf.setTextColor(10, 35, 58)
      pdf.setFontSize(11)
      pdf.text(signatureName, 56.5, 172, {
        align: 'center',
        maxWidth: 53,
      })
      pdf.setFont('helvetica', 'normal')
      pdf.setTextColor(78, 104, 123)
      pdf.setFontSize(8)
      pdf.text('AUTHORIZED SIGNATORY', 56.5, 183, { align: 'center' })

      pdf.addImage(qrCode, 'PNG', 241, 153, 27, 27)
      pdf.setFontSize(7)
      pdf.text('SCAN TO VERIFY', 254.5, 184, { align: 'center' })
      if (studentCode) {
        pdf.setFontSize(8)
        pdf.text(`STUDENT ID  ${studentCode}`, 148.5, 184, { align: 'center' })
      }
      pdf.setFontSize(8)
      pdf.text(`CERTIFICATE ID  ${certificateId}`, 148.5, 190, {
        align: 'center',
      })
      pdf.save(`${certificateId}.pdf`)
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : 'Could not generate the PDF certificate.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="certificate-download">
      <button
        className="dashboard-primary-button"
        disabled={saving || row.status !== 'active'}
        onClick={() => void download()}
        type="button"
      >
        <ArrowDownToLine size={15} /> {saving ? 'Preparing PDF…' : 'Download PDF'}
      </button>
      {error && <div className="notice notice-error" role="alert">{error}</div>}
    </div>
  )
}

function ProfileEditor({
  profile,
  onUpdated,
}: {
  profile: UserProfile
  onUpdated: () => void
}) {
  const [fullName, setFullName] = useState(profile.full_name)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    setSaving(true)
    setError('')
    setNotice('')
    const { error: updateError } = await supabase
      .from('profiles')
      .update({ full_name: fullName.trim() })
      .eq('id', profile.id)
    setSaving(false)
    if (updateError) {
      setError(updateError.message)
      return
    }
    setNotice('Profile updated.')
    onUpdated()
  }

  return (
    <form className="profile-editor" onSubmit={save}>
      {error && <div className="notice notice-error" role="alert">{error}</div>}
      {notice && <div className="notice notice-success" role="status">{notice}</div>}
      <label>
        Full name
        <input
          maxLength={120}
          minLength={2}
          onChange={(event) => setFullName(event.target.value)}
          required
          value={fullName}
        />
      </label>
      <label>
        Email address
        <input disabled type="email" value={profile.email} />
      </label>
      <label>
        Portal
        <input disabled value={profile.role} />
      </label>
      {profile.unique_code && (
        <label>
          Unique ID
          <input disabled value={profile.unique_code} />
        </label>
      )}
      <button className="dashboard-primary-button" disabled={saving} type="submit">
        {saving ? 'Saving…' : 'Save profile'}
      </button>
    </form>
  )
}

export default PortalDashboard
