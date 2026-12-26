import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim()
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()

export const supabaseConfigurationError =
  supabaseUrl && supabasePublishableKey
    ? null
    : 'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in frontend/.env.local, then restart Vite.'

export const supabase =
  supabaseUrl && supabasePublishableKey
    ? createClient(supabaseUrl, supabasePublishableKey, {
        auth: {
          autoRefreshToken: true,
          detectSessionInUrl: true,
          persistSession: true,
        },
      })
    : null

export type PortalRole = 'admin' | 'student' | 'teacher'
export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'suspended'

export interface UserProfile {
  id: string
  full_name: string
  father_name: string | null
  email: string
  role: PortalRole
  approval_status: ApprovalStatus
  unique_code: string | null
  rejection_reason: string | null
  avatar_path: string | null
}

export function isPortalRole(value: unknown): value is PortalRole {
  return value === 'admin' || value === 'student' || value === 'teacher'
}

function isApprovalStatus(value: unknown): value is ApprovalStatus {
  return (
    value === 'pending' ||
    value === 'approved' ||
    value === 'rejected' ||
    value === 'suspended'
  )
}

export function parseUserProfile(value: unknown): UserProfile {
  if (typeof value !== 'object' || value === null) {
    throw new Error('Your profile could not be loaded. Please contact the institute.')
  }

  const profile = value as Record<string, unknown>
  if (
    typeof profile.id !== 'string' ||
    typeof profile.full_name !== 'string' ||
    (profile.father_name !== null && typeof profile.father_name !== 'string') ||
    typeof profile.email !== 'string' ||
    !isPortalRole(profile.role) ||
    !isApprovalStatus(profile.approval_status) ||
    (profile.unique_code !== null && typeof profile.unique_code !== 'string') ||
    (profile.rejection_reason !== null &&
      typeof profile.rejection_reason !== 'string') ||
    (profile.avatar_path !== null && typeof profile.avatar_path !== 'string')
  ) {
    throw new Error('Your profile data is incomplete. Please contact the institute.')
  }

  return {
    id: profile.id,
    full_name: profile.full_name,
    father_name:
      typeof profile.father_name === 'string' && profile.father_name.trim()
        ? profile.father_name.trim()
        : null,
    email: profile.email,
    role: profile.role,
    approval_status: profile.approval_status,
    unique_code: profile.unique_code,
    rejection_reason: profile.rejection_reason,
    avatar_path: typeof profile.avatar_path === 'string' && profile.avatar_path.trim()
      ? profile.avatar_path.trim()
      : null,
  }
}
