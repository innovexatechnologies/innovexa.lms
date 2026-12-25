const DAY_MS = 24 * 60 * 60 * 1000
const AVERAGE_DAYS_PER_MONTH = 365.2425 / 12

function dateValue(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const timestamp = Date.parse(`${value}T00:00:00.000Z`)
  return Number.isFinite(timestamp)
    && new Date(timestamp).toISOString().slice(0, 10) === value
    ? timestamp
    : null
}

export function isValidCourseDate(value: string): boolean {
  return dateValue(value) !== null
}

export function calculateCourseDurationMonths(
  startDate: string | null,
  endDate: string | null,
): number | null {
  if (!startDate || !endDate) return null
  const start = dateValue(startDate)
  const end = dateValue(endDate)
  if (start === null || end === null || end < start) return null
  return Math.round((end - start) / DAY_MS / AVERAGE_DAYS_PER_MONTH)
}

export function formatCourseDate(value: string): string {
  const timestamp = dateValue(value)
  if (timestamp === null) return value
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(timestamp)
}

export function formatCourseDateRange(
  startDate: string | null,
  endDate: string | null,
  durationMonths: number | null,
): string | null {
  if (!startDate && !endDate) return null
  if (startDate && !endDate) return `Starts ${formatCourseDate(startDate)}`
  if (!startDate && endDate) return `Ends ${formatCourseDate(endDate)}`
  if (!startDate || !endDate) return null
  const months = durationMonths ?? calculateCourseDurationMonths(startDate, endDate)
  const duration = months === null
    ? ''
    : ` (${months} ${months === 1 ? 'Month' : 'Months'})`
  return `${formatCourseDate(startDate)} – ${formatCourseDate(endDate)}${duration}`
}
