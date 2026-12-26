export type AutomatedTeacherAttendanceStatus = 'present' | 'late' | 'absent' | 'approved_leave'
export type TeacherAttendanceMarkSource = 'teacher' | 'admin' | 'system'
export type TeacherLeaveKind = 'leave' | 'holiday'
export type TeacherLeaveStatus = 'pending' | 'approved' | 'rejected'

export interface TeacherAttendanceToday {
  attendanceDate: string
  isScheduled: boolean
  shiftStart: string | null
  shiftEnd: string | null
  graceMinutes: number | null
  approvedLeave: boolean
  holiday: boolean
  attendanceId: string | null
  status: AutomatedTeacherAttendanceStatus | null
  checkInAt: string | null
  checkOutAt: string | null
  workedMinutes: number | null
}

export interface TeacherAttendanceDailySummary {
  attendanceDate: string
  presentCount: number
  lateCount: number
  absentCount: number
}

export interface TeacherAttendanceRecord {
  id: string
  teacherId: string
  attendanceDate: string
  status: AutomatedTeacherAttendanceStatus
  note: string | null
  checkInAt: string | null
  checkOutAt: string | null
  workedMinutes: number | null
  markSource: TeacherAttendanceMarkSource
  markedBy: string | null
  overriddenBy: string | null
  overriddenAt: string | null
  overrideReason: string | null
  previousStatus: AutomatedTeacherAttendanceStatus | null
  updatedAt: string
}

export interface TeacherAttendanceSummary {
  teacherId: string
  teacherName: string
  teacherUniqueCode: string | null
  attendanceMonth: string
  scheduledDays: number
  approvedLeaveDays: number
  presentCount: number
  lateCount: number
  absentCount: number
  workedMinutes: number
  attendancePercentage: number | null
}

export interface TeacherSchedule {
  id: string
  teacherId: string
  startTime: string
  endTime: string
  graceMinutes: number
  activeDays: number[]
  effectiveFrom: string
  effectiveTo: string | null
}

export interface TeacherLeave {
  id: string
  teacherId: string | null
  leaveDate: string
  leaveKind: TeacherLeaveKind
  status: TeacherLeaveStatus
  reason: string
  reviewedBy: string | null
  reviewedAt: string | null
  reviewNote: string | null
  quotaOverrideBy: string | null
  quotaOverrideAt: string | null
  quotaOverrideReason: string | null
  createdAt: string
}

export interface TeacherAttendanceAudit {
  id: string
  attendanceId: string
  teacherId: string
  attendanceDate: string
  previousStatus: AutomatedTeacherAttendanceStatus | null
  newStatus: AutomatedTeacherAttendanceStatus
  previousCheckInAt: string | null
  previousCheckOutAt: string | null
  checkInAt: string | null
  checkOutAt: string | null
  overriddenBy: string
  overriddenByName: string | null
  overriddenAt: string
  overrideReason: string
}
