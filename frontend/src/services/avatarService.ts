import { supabase, supabaseConfigurationError } from '../lib/supabase'

const AVATAR_BUCKET = 'avatars'
const MAX_AVATAR_SIZE = 2 * 1024 * 1024

export interface AvatarUploadResult {
  avatarPath: string
  cleanupError: string | null
}

export interface AvatarRemovalResult {
  cleanupError: string | null
}

function requireClient() {
  if (!supabase) {
    throw new Error(supabaseConfigurationError ?? 'Supabase is not configured.')
  }
  return supabase
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function validateAvatarFile(file: File): string {
  if (file.size === 0) {
    throw new Error('Choose a non-empty image file.')
  }
  if (file.size > MAX_AVATAR_SIZE) {
    throw new Error('Profile images must be 2 MB or smaller.')
  }

  switch (file.type) {
    case 'image/jpeg':
      return 'jpg'
    case 'image/png':
      return 'png'
    case 'image/webp':
      return 'webp'
    default:
      throw new Error('Choose a JPEG, PNG, or WebP image.')
  }
}

export function getAvatarPublicUrl(avatarPath: string): string {
  return requireClient().storage.from(AVATAR_BUCKET).getPublicUrl(avatarPath).data.publicUrl
}

function isUserAvatarPath(userId: string, avatarPath: string): boolean {
  return avatarPath.startsWith(`${userId}/`)
    && avatarPath.split('/').length === 2
    && !avatarPath.includes('..')
}

async function removeStoredAvatar(avatarPath: string): Promise<string | null> {
  try {
    const { error } = await requireClient().storage.from(AVATAR_BUCKET).remove([avatarPath])
    return error?.message ?? null
  } catch (error) {
    return errorMessage(error)
  }
}

export async function uploadAvatar(
  userId: string,
  file: File,
  previousAvatarPath: string | null,
): Promise<AvatarUploadResult> {
  const extension = validateAvatarFile(file)
  const client = requireClient()
  const avatarPath = `${userId}/avatar-${Date.now()}-${crypto.randomUUID()}.${extension}`
  const bucket = client.storage.from(AVATAR_BUCKET)
  const { error: uploadError } = await bucket.upload(avatarPath, file, {
    cacheControl: '3600',
    contentType: file.type,
    upsert: false,
  })
  if (uploadError) {
    throw new Error(`Could not upload the profile photo: ${uploadError.message}`)
  }

  const { data: updatedProfile, error: updateError } = await client
    .from('profiles')
    .update({ avatar_path: avatarPath })
    .eq('id', userId)
    .select('id')
    .maybeSingle()

  if (updateError || !updatedProfile) {
    const saveMessage = updateError?.message ?? 'the profile row was not updated.'
    const cleanupError = await removeStoredAvatar(avatarPath)
    const cleanupMessage = cleanupError
      ? ` The uploaded file could not be cleaned up: ${cleanupError}`
      : ''
    throw new Error(`Could not save the profile photo: ${saveMessage}.${cleanupMessage}`)
  }

  let cleanupError: string | null = null
  if (previousAvatarPath && previousAvatarPath !== avatarPath) {
    cleanupError = isUserAvatarPath(userId, previousAvatarPath)
      ? await removeStoredAvatar(previousAvatarPath)
      : 'The previous photo path is not inside your account folder.'
  }

  return { avatarPath, cleanupError }
}

export async function removeAvatar(
  userId: string,
  avatarPath: string | null,
): Promise<AvatarRemovalResult> {
  const client = requireClient()
  const { data: updatedProfile, error: updateError } = await client
    .from('profiles')
    .update({ avatar_path: null })
    .eq('id', userId)
    .select('id')
    .maybeSingle()

  if (updateError || !updatedProfile) {
    throw new Error(`Could not remove the profile photo: ${updateError?.message ?? 'the profile row was not updated.'}`)
  }

  if (!avatarPath) {
    return { cleanupError: null }
  }

  if (!isUserAvatarPath(userId, avatarPath)) {
    return { cleanupError: 'The saved photo path is not inside your account folder.' }
  }

  return { cleanupError: await removeStoredAvatar(avatarPath) }
}
