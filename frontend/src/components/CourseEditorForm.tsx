import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Check, Clock3, ImagePlus, X } from 'lucide-react'
import type {
  CourseCatalogItem,
  CourseCategoryOption,
  CourseStatus,
} from '../types/course'
import { calculateCourseDurationMonths, formatCourseDateRange } from '../utils/courseDates'
import { countCourseCharacters } from '../utils/courseText'
import { validateCourseThumbnailFile } from '../utils/courseThumbnail'

export interface CourseEditorValues {
  title: string
  shortDescription: string
  description: string
  categoryId: string
  durationHours: number | null
  creditHours: number
  startDate: string | null
  endDate: string | null
  durationMonths: number | null
  thumbnailFile: File | null
  status: CourseStatus
  announceStudents: boolean
}

export function CourseEditorForm({
  course,
  categories,
  saving,
  error,
  onCancel,
  onValidationStateChange,
  onSubmit,
}: {
  course: CourseCatalogItem | null
  categories: CourseCategoryOption[]
  saving: boolean
  error: string
  onCancel: () => void
  onValidationStateChange: (validating: boolean) => void
  onSubmit: (values: CourseEditorValues) => void
}) {
  const [title, setTitle] = useState(course?.title ?? '')
  const [shortDescription, setShortDescription] = useState(course?.shortDescription ?? '')
  const [description, setDescription] = useState(course?.description ?? '')
  const [categoryId, setCategoryId] = useState(course?.categoryId ?? '')
  const [durationHours, setDurationHours] = useState(
    course?.durationHours === null || course?.durationHours === undefined
      ? ''
      : String(course.durationHours),
  )
  const [creditHours, setCreditHours] = useState(
    course?.creditHours === null || course?.creditHours === undefined
      ? ''
      : String(course.creditHours),
  )
  const [startDate, setStartDate] = useState(course?.startDate ?? '')
  const [endDate, setEndDate] = useState(course?.endDate ?? '')
  const [status, setStatus] = useState<CourseStatus>(course?.status ?? 'draft')
  const [thumbnailFile, setThumbnailFile] = useState<File | null>(null)
  const [announceStudents, setAnnounceStudents] = useState(false)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [previewFailed, setPreviewFailed] = useState(false)
  const [formError, setFormError] = useState('')
  const [validatingImage, setValidatingImage] = useState(false)
  const thumbnailInput = useRef<HTMLInputElement>(null)
  const durationMonths = calculateCourseDurationMonths(
    startDate || null,
    endDate || null,
  )
  const dateRange = formatCourseDateRange(
    startDate || null,
    endDate || null,
    durationMonths,
  )
  const descriptionLength = countCourseCharacters(shortDescription.trim())
  const descriptionIsValid = descriptionLength >= 40 && descriptionLength <= 160
  const courseDetailsLength = countCourseCharacters(description.trim())
  const courseDetailsIsValid = courseDetailsLength <= 1000

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl)
    }
  }, [previewUrl])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFormError('')
    const cleanTitle = title.trim()
    const cleanShortDescription = shortDescription.trim()
    if (countCourseCharacters(cleanTitle) < 5 || countCourseCharacters(cleanTitle) > 60) {
      setFormError('Course title must be between 5 and 60 characters.')
      return
    }
    if (
      countCourseCharacters(cleanShortDescription) < 40
      || countCourseCharacters(cleanShortDescription) > 160
    ) {
      setFormError('Short description must be between 40 and 160 characters.')
      return
    }
    if (countCourseCharacters(description.trim()) > 1000) {
      setFormError('Course details must be 1000 characters or fewer.')
      return
    }
    if (!categoryId) {
      setFormError('Choose a course category.')
      return
    }
    if (startDate && endDate && endDate < startDate) {
      setFormError('Course end date must be on or after the start date.')
      return
    }
    const parsedHours = durationHours.trim() ? Number(durationHours) : null
    if (parsedHours !== null && (!Number.isFinite(parsedHours) || parsedHours < 0)) {
      setFormError('Learning hours must be a non-negative number.')
      return
    }
    const parsedCredits = Number(creditHours)
    if (
      !creditHours.trim()
      || !Number.isFinite(parsedCredits)
      || parsedCredits <= 0
      || parsedCredits > 999.99
      || Number(parsedCredits.toFixed(2)) !== parsedCredits
    ) {
      setFormError('Enter course credit hours greater than 0, up to 999.99, with at most 2 decimal places.')
      return
    }
    setValidatingImage(true)
    onValidationStateChange(true)
    try {
      if (thumbnailFile) await validateCourseThumbnailFile(thumbnailFile)
    } catch (imageError) {
      setValidatingImage(false)
      onValidationStateChange(false)
      setFormError(imageError instanceof Error ? imageError.message : 'The course image is invalid.')
      return
    }
    setValidatingImage(false)
    onValidationStateChange(false)
    onSubmit({
      title: cleanTitle,
      shortDescription: cleanShortDescription,
      description: description.trim(),
      categoryId,
      durationHours: parsedHours,
      creditHours: parsedCredits,
      startDate: startDate || null,
      endDate: endDate || null,
      durationMonths,
      thumbnailFile,
      status,
      announceStudents: !course && announceStudents,
    })
  }

  const currentImage = previewUrl ?? course?.thumbnailUrl ?? null
  const imageVisible = currentImage && !previewFailed

  return (
    <form className="dashboard-form dashboard-modal-form course-editor-form" onSubmit={(event) => void submit(event)}>
      {error && <div className="dashboard-alert dashboard-alert-error modal-form-error" role="alert">{error}</div>}
      {formError && <div className="dashboard-alert dashboard-alert-error modal-form-error" role="alert">{formError}</div>}

      <label className="dashboard-form-wide">
        Course title
        <input
          autoFocus
          maxLength={60}
          onChange={(event) => setTitle(event.target.value)}
          required
          value={title}
        />
        <span className="course-form-help">Use 5–60 characters. Titles are limited to two lines on course cards.</span>
      </label>

      <label className="dashboard-form-wide">
        Short description
        <textarea
          maxLength={160}
          onChange={(event) => setShortDescription(event.target.value)}
          required
          rows={3}
          value={shortDescription}
        />
        <span className={`course-description-counter ${descriptionIsValid ? 'is-valid' : 'is-invalid'}`} aria-live="polite">
          {descriptionLength}/160 characters · 40–160 required
        </span>
      </label>

      <label className="dashboard-form-wide">
        Course details (optional)
        <textarea
          maxLength={1000}
          onChange={(event) => setDescription(event.target.value)}
          rows={4}
          value={description}
        />
        <span className={`course-description-counter ${courseDetailsIsValid ? 'is-valid' : 'is-invalid'}`} aria-live="polite">
          {courseDetailsLength}/1000 characters · Optional
        </span>
      </label>

      <label className="dashboard-form-wide">
        Category
        <select
          onChange={(event) => setCategoryId(event.target.value)}
          required
          value={categoryId}
        >
          <option value="">Choose a category</option>
          {categories.map((category) => (
            <option key={category.id} value={category.id}>{category.name}</option>
          ))}
        </select>
      </label>

      <div className="course-thumbnail-editor dashboard-form-wide">
        <div>
          <strong>Course image</strong>
          <span>16:9 JPG, PNG, or WEBP · recommended 1280×720 · minimum 800×450 · maximum 2 MB</span>
        </div>
        <div className="course-thumbnail-preview">
          {imageVisible ? (
            <img
              alt={thumbnailFile ? 'Selected course image preview' : `${course?.title ?? 'Course'} image`}
              onError={() => setPreviewFailed(true)}
              src={currentImage}
            />
          ) : (
            <div className="course-editor-image-fallback">
              <ImagePlus aria-hidden="true" size={24} />
              <span>16:9 course image preview</span>
            </div>
          )}
        </div>
        <label className="course-thumbnail-input">
          Upload course image
          <input
            accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
            ref={thumbnailInput}
            onChange={(event) => {
              const selectedFile = event.target.files?.[0] ?? null
              setThumbnailFile(selectedFile)
              setPreviewUrl(selectedFile ? URL.createObjectURL(selectedFile) : null)
              setPreviewFailed(false)
              setFormError('')
            }}
            type="file"
          />
        </label>
        {thumbnailFile && (
          <button
            className="course-thumbnail-remove"
            onClick={() => {
              setThumbnailFile(null)
              setPreviewUrl(null)
              setPreviewFailed(false)
              if (thumbnailInput.current) thumbnailInput.current.value = ''
            }}
            type="button"
          >
            <X aria-hidden="true" size={14} />
            {course ? 'Keep existing image' : 'Remove selected image'}
          </button>
        )}
      </div>

      <label>
        Start date (optional)
        <input
          onChange={(event) => setStartDate(event.target.value)}
          type="date"
          value={startDate}
        />
      </label>
      <label>
        End date (optional)
        <input
          onChange={(event) => setEndDate(event.target.value)}
          type="date"
          value={endDate}
        />
      </label>

      <div className="course-duration-preview dashboard-form-wide" aria-live="polite">
        <Clock3 aria-hidden="true" size={16} />
        <span>
          {durationMonths !== null
            ? `Calculated duration: ${durationMonths} ${durationMonths === 1 ? 'Month' : 'Months'}`
            : 'Select both course dates to calculate the duration in months.'}
        </span>
      </div>
      {dateRange && (
        <div className="course-date-range-badge course-form-date-badge dashboard-form-wide">
          {dateRange}
        </div>
      )}

      <label>
        Learning hours (optional)
        <input
          min="0"
          onChange={(event) => setDurationHours(event.target.value)}
          step="0.5"
          type="number"
          value={durationHours}
        />
      </label>
      <label>
        Course credit hours
        <input
          max="999.99"
          min="0.01"
          onChange={(event) => setCreditHours(event.target.value)}
          required
          step="0.01"
          type="number"
          value={creditHours}
        />
        <span className="course-form-help">
          Use the institute-approved credit value. This is separate from learning hours and weights cross-course grades.
        </span>
      </label>

      {course ? (
        <label>
          Course status
          <select
            onChange={(event) => setStatus(event.target.value as CourseStatus)}
            value={status}
          >
            <option value="draft">Draft</option>
            <option value="published">Published</option>
            <option value="archived">Archived</option>
          </select>
        </label>
      ) : (
        <label className="dashboard-checkbox course-announcement-option dashboard-form-wide">
          <input
            checked={announceStudents}
            onChange={(event) => setAnnounceStudents(event.target.checked)}
            type="checkbox"
          />
          Publish a student awareness announcement after saving. This does not grant course access.
        </label>
      )}

      <div className="dashboard-form-actions">
        <button className="dashboard-secondary-button" disabled={saving || validatingImage} onClick={onCancel} type="button">
          Cancel
        </button>
        <button className="dashboard-primary-button" disabled={saving || validatingImage || categories.length === 0} type="submit">
          <Check aria-hidden="true" size={15} />
          {validatingImage
            ? 'Checking image…'
            : saving
              ? 'Saving…'
              : course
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
  )
}
