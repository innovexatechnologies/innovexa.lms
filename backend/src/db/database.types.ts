export type UserRole = 'admin' | 'student' | 'teacher'
export type AccountStatus = 'pending' | 'active' | 'suspended'

export type UserRow = {
  id: string
  full_name: string
  email: string
  password_hash: string
  role: UserRole
  status: AccountStatus
  created_at: string
  updated_at: string
}

export type Database = {
  public: {
    Tables: {
      users: {
        Row: UserRow
        Insert: Omit<UserRow, 'id' | 'created_at' | 'updated_at'> &
          Partial<Pick<UserRow, 'id' | 'created_at' | 'updated_at'>>
        Update: Partial<Omit<UserRow, 'id' | 'created_at'>>
        Relationships: []
      }
    }
    Views: { [_ in never]: never }
    Functions: { [_ in never]: never }
    Enums: {
      user_role: UserRole
      account_status: AccountStatus
    }
    CompositeTypes: { [_ in never]: never }
  }
}
