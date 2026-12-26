import { useEffect, useRef, useState } from 'react'
import { ArrowRight, BookOpen, CalendarDays, Clock3, X } from 'lucide-react'
import type { CourseCatalogItem } from '../types/course'
import { formatCourseDateRange } from '../utils/courseDates'

export interface CourseCardAction {
  label: string
  onClick: () => void
  disabled?: boolean
  variant?: 'primary' | 'text'
}

export function CourseCatalogCard({
  course,
  statusLabel,
  statusTone = 'approved',
  action,
}: {
  course: CourseCatalogItem
  statusLabel: string
  statusTone?: string
  action?: CourseCardAction
}) {
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const detailsDialog = useRef<HTMLDialogElement>(null)
  const dateRange = formatCourseDateRange(
    course.startDate,
    course.endDate,
    course.durationMonths,
  )
  const summary = course.shortDescription || 'Course overview will be added soon.'

  useEffect(() => {
    const dialog = detailsDialog.current
    if (!dialog) return
    if (detailsOpen && !dialog.open) dialog.showModal()
    if (!detailsOpen && dialog.open) dialog.close()
  }, [detailsOpen])

  return (
    <article className="course-catalog-card">
      <div className="course-catalog-thumbnail">
        {course.thumbnailUrl && failedImageUrl !== course.thumbnailUrl ? (
          <img
            alt={`${course.title} course`}
            loading="lazy"
            onError={() => setFailedImageUrl(course.thumbnailUrl)}
            src={course.thumbnailUrl}
          />
        ) : (
          <div className="course-catalog-placeholder" aria-label="Course image placeholder">
            <BookOpen aria-hidden="true" size={30} />
            <span>INNOVEXA.LMS</span>
          </div>
        )}
      </div>
      <div className="course-catalog-card-content">
        <div className="course-catalog-card-kicker">
          <span className="course-category-label">{course.categoryName}</span>
          <span className={`status-pill status-${statusTone}`}>{statusLabel}</span>
        </div>
        <h2 className="course-catalog-card-title">{course.title}</h2>
        <p className="course-catalog-card-summary">{summary}</p>
        <div className={`course-date-range-badge${dateRange ? '' : ' course-date-range-undated'}`}>
          <CalendarDays aria-hidden="true" size={14} />
          <span>{dateRange || 'Dates to be announced'}</span>
        </div>
        <button
          className="course-catalog-details-trigger"
          onClick={() => setDetailsOpen(true)}
          type="button"
        >
          View course details
        </button>
        {action && (
          <button
            className={action.variant === 'text' ? 'course-catalog-text-action' : 'dashboard-primary-button'}
            disabled={action.disabled}
            onClick={action.onClick}
            type="button"
          >
            {action.label} <ArrowRight aria-hidden="true" size={15} />
          </button>
        )}
      </div>
      <dialog
        aria-labelledby={`course-details-title-${course.id}`}
        className="course-details-dialog"
        onClose={() => setDetailsOpen(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget) detailsDialog.current?.close()
        }}
        ref={detailsDialog}
      >
        <header className="course-details-dialog-header">
          <div>
            <span>{course.categoryName}</span>
            <h2 id={`course-details-title-${course.id}`}>{course.title}</h2>
          </div>
          <button
            aria-label="Close course details"
            className="dashboard-modal-close"
            onClick={() => detailsDialog.current?.close()}
            type="button"
          >
            <X size={17} />
          </button>
        </header>
        <div className="course-details-dialog-content">
          <p className="course-details-short-description">{course.shortDescription || summary}</p>
          <p className="course-details-description">
            {course.description || 'Detailed course information will be added soon.'}
          </p>
          <div className="course-details-metadata">
            <span className={`course-date-range-badge${dateRange ? '' : ' course-date-range-undated'}`}>
              <CalendarDays aria-hidden="true" size={14} />
              {dateRange || 'Dates to be announced'}
            </span>
            {course.durationHours !== null && course.durationHours > 0 && (
              <span className="course-duration-detail">
                <Clock3 aria-hidden="true" size={14} />
                {course.durationHours} learning hours
              </span>
            )}
            <span className="course-duration-detail">
              <BookOpen aria-hidden="true" size={14} />
              {course.creditHours === null
                ? 'Credit hours not configured'
                : `${course.creditHours} ${course.creditHours === 1 ? 'credit' : 'credits'}`}
            </span>
          </div>
        </div>
      </dialog>
    </article>
  )
}
