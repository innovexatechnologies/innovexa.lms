export type StudentAttendanceStatus = 'present' | 'absent' | 'late' | 'excused'
export type TeacherAttendanceStatus = 'present' | 'absent' | 'late' | 'leave'

export interface AttendanceCourse {
  id: string
  title: string
}

export interface AttendanceStudent {
  id: string
  fullName: string
  email: string
  uniqueCode: string | null
}

export interface AttendanceTeacher {
  id: string
  fullName: string
  email: string
  uniqueCode: string | null
}

export interface StudentAttendanceRecord {
  id: string
  courseId: string
  courseTitle: string
  studentId: string
  studentName: string
  studentUniqueCode: string | null
  attendanceDate: string
  status: StudentAttendanceStatus
  note: string | null
  markedBy: string | null
  updatedAt: string
}

export interface TeacherAttendanceRecord {
  id: string
  teacherId: string
  teacherName: string
  teacherUniqueCode: string | null
  attendanceDate: string
  status: TeacherAttendanceStatus
  note: string | null
  markedBy: string | null
  updatedAt: string
}

export interface AttendanceDraft {
  status: StudentAttendanceStatus | ''
  note: string
}

export interface TeacherAttendanceDraft {
  status: TeacherAttendanceStatus | ''
  note: string
}
