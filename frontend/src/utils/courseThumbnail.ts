export type CourseThumbnailMime = 'image/jpeg' | 'image/png' | 'image/webp'

const IMAGE_TYPES: Record<string, { mime: CourseThumbnailMime; extension: string }> = {
  jpg: { mime: 'image/jpeg', extension: 'jpg' },
  jpeg: { mime: 'image/jpeg', extension: 'jpg' },
  png: { mime: 'image/png', extension: 'png' },
  webp: { mime: 'image/webp', extension: 'webp' },
}

export function courseThumbnailType(file: File): {
  mime: CourseThumbnailMime
  extension: string
} {
  const extension = file.name.split('.').pop()?.toLocaleLowerCase() ?? ''
  const byExtension = IMAGE_TYPES[extension]
  const normalizedMime = file.type.toLocaleLowerCase() === 'image/jpg'
    ? 'image/jpeg'
    : file.type.toLocaleLowerCase()
  const byMime = Object.values(IMAGE_TYPES).find((item) => item.mime === normalizedMime)
  const selected = byExtension ?? byMime
  if (!selected || (byExtension && byMime && byExtension.mime !== byMime.mime)) {
    throw new Error('Choose a JPG, JPEG, PNG, or WEBP image.')
  }
  if (normalizedMime && !byMime) {
    throw new Error('Choose a JPG, JPEG, PNG, or WEBP image.')
  }
  return selected
}

export async function validateCourseThumbnailFile(file: File): Promise<void> {
  courseThumbnailType(file)
  if (file.size > 2 * 1024 * 1024) {
    throw new Error('Course images must be 2 MB or smaller.')
  }

  const previewUrl = URL.createObjectURL(file)
  try {
    const dimensions = await new Promise<{ width: number; height: number }>((resolve, reject) => {
      const image = new Image()
      image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight })
      image.onerror = () => reject(new Error('The selected file is not a readable image.'))
      image.src = previewUrl
    })
    if (dimensions.width < 800 || dimensions.height < 450) {
      throw new Error('Course images must be at least 800 × 450 pixels.')
    }
    if (dimensions.width * 9 !== dimensions.height * 16) {
      throw new Error('Course images must use a 16:9 aspect ratio.')
    }
  } finally {
    URL.revokeObjectURL(previewUrl)
  }
}
