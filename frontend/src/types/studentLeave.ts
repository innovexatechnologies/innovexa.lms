export type StudentLeaveType = 'sick' | 'personal' | 'emergency' | 'other'
export type StudentLeaveStatus = 'pending' | 'approved' | 'rejected'

export interface StudentLeaveRequest {
  id: string
  studentId: string
  studentName: string
  studentEmail: string | null
  studentUniqueCode: string | null
  startDate: string
  endDate: string
  leaveType: StudentLeaveType
  reason: string
  status: StudentLeaveStatus
  reviewNote: string | null
  reviewedByName: string | null
  reviewedAt: string | null
  quotaOverrideReason: string | null
  quotaOverrideByName: string | null
  quotaOverrideAt: string | null
  createdAt: string
}

export interface StudentAttendanceSummary {
  studentId: string
  studentName: string
  studentUniqueCode: string | null
  courseId: string | null
  courseTitle: string
  totalClasses: number
  presentCount: number
  lateCount: number
  absentCount: number
  approvedLeaveDays: number
  attendancePercentage: number | null
}
