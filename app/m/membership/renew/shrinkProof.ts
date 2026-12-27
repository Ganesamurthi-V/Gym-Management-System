/**
 * The live host refuses request bodies over 6 MB, and it counts them after base64, so a file can be about 4.5 MB.
 * Phone photos are often bigger: they are made smaller here, before sending. A PDF cannot be.
 */
export const MAX_SEND_BYTES = 4 * 1024 * 1024

const MAX_SIDE = 2400

/** The file to send, or null when it is too big and cannot be made smaller. */
export async function shrinkProof(file: File): Promise<File | null> {
  if (file.size <= MAX_SEND_BYTES) return file
  if (!file.type.startsWith('image/')) return null
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(img.naturalWidth * scale)
    canvas.height = Math.round(img.naturalHeight * scale)
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    // JPEG has no transparency: without this a see-through screenshot turns black.
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    for (const quality of [0.85, 0.6]) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
      if (blob && blob.size <= MAX_SEND_BYTES) {
        return new File([blob], file.name.replace(/\.[^.]*$/, '') + '.jpg', { type: 'image/jpeg' })
      }
    }
    return null
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
}
