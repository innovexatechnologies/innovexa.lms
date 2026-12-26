import { useState } from 'react'
import { getAvatarPublicUrl } from '../services/avatarService'

interface UserAvatarProps {
  fullName: string
  avatarPath: string | null
  className?: string
  previewUrl?: string | null
}

export function UserAvatar({
  fullName,
  avatarPath,
  className = '',
  previewUrl = null,
}: UserAvatarProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const imageUrl = previewUrl || (avatarPath ? getAvatarPublicUrl(avatarPath) : null)
  const initial = Array.from(fullName.trim())[0]?.toLocaleUpperCase() || '?'

  return (
    <span
      aria-label={`Avatar for ${fullName}, initial ${initial}`}
      className={`user-avatar ${className}`.trim()}
      role="img"
    >
      {imageUrl && failedUrl !== imageUrl ? (
        <img
          alt=""
          className="user-avatar-image"
          onError={() => setFailedUrl(imageUrl)}
          src={imageUrl}
        />
      ) : (
        initial
      )}
    </span>
  )
}
