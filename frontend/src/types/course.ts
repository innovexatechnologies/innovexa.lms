export type CourseStatus = 'draft' | 'published' | 'archived'

export interface CourseCategoryOption {
  id: string
  name: string
}

export interface CourseCatalogItem {
  id: string
  title: string
  shortDescription: string | null
  description: string
  thumbnailPath: string | null
  thumbnailUrl: string | null
  categoryId: string
  categoryName: string
  teacherName: string | null
  teacherUniqueCode: string | null
  status: CourseStatus
  teacherId: string | null
  startDate: string | null
  endDate: string | null
  durationMonths: number | null
  durationHours: number | null
  creditHours: number | null
}
