const DAY_MILLISECONDS = 24 * 60 * 60 * 1000

export function utcDateAtOffset(offsetDays = 0): string {
  const date = new Date()
  date.setUTCHours(0, 0, 0, 0)
  date.setTime(date.getTime() + offsetDays * DAY_MILLISECONDS)
  return date.toISOString().slice(0, 10)
}

export function isAttendanceDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const timestamp = Date.parse(`${value}T00:00:00.000Z`)
  return Number.isFinite(timestamp)
    && new Date(timestamp).toISOString().slice(0, 10) === value
}

export function utcMonthBounds(value: string): { start: string; end: string } {
  if (!isAttendanceDate(value)) throw new Error('Choose a valid attendance date.')
  const year = Number(value.slice(0, 4))
  const month = Number(value.slice(5, 7))
  const start = `${value.slice(0, 7)}-01`
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return { start, end: `${value.slice(0, 7)}-${String(lastDay).padStart(2, '0')}` }
}

export function isRecentTeacherAttendanceDate(value: string): boolean {
  return isAttendanceDate(value)
    && value >= utcDateAtOffset(-1)
    && value <= utcDateAtOffset()
}
