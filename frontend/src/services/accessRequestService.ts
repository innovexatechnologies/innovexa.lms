import {
  parseUserProfile,
  supabase,
  type ApprovalStatus,
  type UserProfile,
} from '../lib/supabase'

export const ACCESS_REQUEST_CHANNEL = 'innovexa-access-request-status'

export interface AccessRequestStatusMessage {
  status: ApprovalStatus
  role: UserProfile['role']
  rejectionReason: string | null
  updatedAt: string
}

function requireClient() {
  if (!supabase) throw new Error('Supabase is not configured.')
  return supabase
}

function parseStatusMessage(value: unknown): AccessRequestStatusMessage | null {
  if (typeof value !== 'object' || value === null) return null
  const row = value as Record<string, unknown>
  if (
    typeof row.updatedAt !== 'string'
    || (row.rejectionReason !== null && typeof row.rejectionReason !== 'string')
    || (row.role !== 'student' && row.role !== 'teacher')
    || !['pending', 'approved', 'rejected', 'suspended'].includes(String(row.status))
  ) {
    return null
  }
  return {
    status: row.status as ApprovalStatus,
    role: row.role,
    rejectionReason: row.rejectionReason as string | null,
    updatedAt: row.updatedAt,
  }
}

export function confirmationRedirectUrl(): string {
  return `${window.location.origin}/auth/confirm-status`
}

export async function completeEmailConfirmation(): Promise<UserProfile> {
  const client = requireClient()
  const url = new URL(window.location.href)
  const code = url.searchParams.get('code')
  const tokenHash = url.searchParams.get('token_hash')
  const verificationType = url.searchParams.get('type')
  const hash = new URLSearchParams(url.hash.slice(1))
  const accessToken = hash.get('access_token')
  const refreshToken = hash.get('refresh_token')

  try {
    const { data: existingSession, error: sessionError } = await client.auth.getSession()
    if (sessionError) throw sessionError

    if (!existingSession.session && code) {
      const { error } = await client.auth.exchangeCodeForSession(code)
      if (error) {
        const { data: racedSession } = await client.auth.getSession()
        if (!racedSession.session) throw error
      }
    } else if (
      !existingSession.session
      && tokenHash
      && (verificationType === 'signup' || verificationType === 'email')
    ) {
      const { error } = await client.auth.verifyOtp({
        token_hash: tokenHash,
        type: verificationType,
      })
      if (error) throw error
    } else if (!existingSession.session && accessToken && refreshToken) {
      const { error } = await client.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      })
      if (error) throw error
    }

    const { data, error } = await client.auth.getSession()
    if (error) throw error
    if (!data.session) {
      throw new Error('This confirmation link is invalid or has expired. Request a new link and try again.')
    }

    const profileResult = await client
      .from('profiles')
      .select('id,full_name,father_name,email,role,approval_status,unique_code,rejection_reason,avatar_path')
      .eq('id', data.session.user.id)
      .maybeSingle()
    if (profileResult.error) throw profileResult.error
    if (!profileResult.data) throw new Error('Your account profile could not be found.')

    const profile = parseUserProfile(profileResult.data)
    if (profile.role !== 'student' && profile.role !== 'teacher') {
      throw new Error('This confirmation link does not belong to a student or teacher request.')
    }
    return profile
  } finally {
    const cleanUrl = new URL(window.location.href)
    cleanUrl.hash = ''
    cleanUrl.searchParams.delete('code')
    cleanUrl.searchParams.delete('token_hash')
    cleanUrl.searchParams.delete('type')
    cleanUrl.searchParams.delete('access_token')
    cleanUrl.searchParams.delete('refresh_token')
    window.history.replaceState({}, '', cleanUrl.pathname + cleanUrl.search)
  }
}

export function broadcastAccessRequestStatus(profile: UserProfile): void {
  if (!('BroadcastChannel' in window)) return
  const channel = new BroadcastChannel(ACCESS_REQUEST_CHANNEL)
  channel.postMessage({
    status: profile.approval_status,
    role: profile.role,
    rejectionReason: profile.rejection_reason,
    updatedAt: new Date().toISOString(),
  } satisfies AccessRequestStatusMessage)
  channel.close()
}

export function listenForAccessRequestStatus(
  callback: (message: AccessRequestStatusMessage) => void,
): () => void {
  if (!('BroadcastChannel' in window)) return () => undefined
  const channel = new BroadcastChannel(ACCESS_REQUEST_CHANNEL)
  channel.onmessage = (event: MessageEvent<unknown>) => {
    const message = parseStatusMessage(event.data)
    if (message) callback(message)
  }
  return () => channel.close()
}

export async function signInForAccessRequest(
  email: string,
  password: string,
) {
  const client = requireClient()
  const { data, error } = await client.auth.signInWithPassword({
    email: email.trim(),
    password,
  })
  if (error) throw error
  return data.session
}

export async function loadAccessRequestProfile(
  userId: string,
): Promise<UserProfile> {
  const client = requireClient()
  const { data, error } = await client
    .from('profiles')
    .select('id,full_name,father_name,email,role,approval_status,unique_code,rejection_reason,avatar_path')
    .eq('id', userId)
    .maybeSingle()
  if (error) throw error
  if (!data) throw new Error('Your account profile could not be found.')
  return parseUserProfile(data)
}

export function subscribeToAccessRequestProfile(
  userId: string,
  callback: (profile: UserProfile) => void,
): () => void {
  const client = requireClient()
  const channel = client
    .channel(`access-request-profile-${userId}`)
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'profiles',
        filter: `id=eq.${userId}`,
      },
      (payload) => {
        try {
          const profile = parseUserProfile(payload.new)
          if (profile.role === 'student' || profile.role === 'teacher') {
            callback(profile)
          }
        } catch {
          // Ignore malformed realtime payloads; the focus/poll fallback revalidates.
        }
      },
    )
    .subscribe()

  return () => {
    void client.removeChannel(channel)
  }
}
