import { useState } from 'react'
import { ArrowRight, BookOpen, CalendarDays, Clock3 } from 'lucide-react'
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
  const dateRange = formatCourseDateRange(
    course.startDate,
    course.endDate,
    course.durationMonths,
  )
  const summary = course.shortDescription || course.description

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
        <p className="course-catalog-card-summary">
          {summary || 'Course overview will be added soon.'}
        </p>
        {dateRange && (
          <div className="course-date-range-badge">
            <CalendarDays aria-hidden="true" size={14} />
            <span>{dateRange}</span>
          </div>
        )}
        <details className="course-catalog-details">
          <summary>Course details</summary>
          <div className="course-catalog-details-content">
            <p>{course.description || summary || 'Course details will be added soon.'}</p>
            {dateRange ? (
              <span className="course-date-range-badge">
                <CalendarDays aria-hidden="true" size={14} />
                {dateRange}
              </span>
            ) : (
              <span className="course-date-range-badge course-date-range-undated">
                <CalendarDays aria-hidden="true" size={14} />
                Dates to be announced
              </span>
            )}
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
        </details>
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
    </article>
  )
}
