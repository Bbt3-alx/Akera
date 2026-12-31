const side = 48
const rgbLength = side * side * 3
const invalid = 'Choisissez une photo PNG ou JPEG valide.'
const unavailable = 'Ce navigateur ne permet pas de préparer la photo.'

function checkSize(width: number, height: number) {
  if (!width || !height) throw new Error(invalid)
  if (width > 8192 || height > 8192 || width * height > 4096 * 4096)
    throw new Error(
      'La photo dépasse la limite de 8 192 pixels par côté ou de 16 777 216 pixels au total.',
    )
}

// A compressed file can describe a very large bitmap. Read the PNG header or
// JPEG frame dimensions before allocating it, skipping EXIF and other metadata.
function checkHeader(data: DataView, type: string) {
  const size = data.byteLength
  if (type === 'image/png') {
    if (
      size < 33 ||
      data.getUint32(0) !== 0x89504e47 ||
      data.getUint32(4) !== 0x0d0a1a0a ||
      data.getUint32(8) !== 13 ||
      data.getUint32(12) !== 0x49484452
    )
      throw new Error(invalid)
    return checkSize(data.getUint32(16), data.getUint32(20))
  }

  if (size < 2 || data.getUint16(0) !== 0xffd8) throw new Error(invalid)
  let pos = 2
  while (pos < size && data.getUint8(pos) === 0xff) {
    while (pos < size && data.getUint8(pos) === 0xff) pos++
    if (pos + 3 > size) break
    const marker = data.getUint8(pos++)
    if (marker === 0xda || marker === 0xd9) break
    const length = data.getUint16(pos)
    if (length < 2 || pos + length > size) break
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (length < 8) break
      return checkSize(data.getUint16(pos + 5), data.getUint16(pos + 3))
    }
    pos += length
  }
  throw new Error(invalid)
}

export async function readProfileImage(file: File, fit: 'cover' | 'contain' = 'cover'): Promise<string> {
  if (!(file instanceof File) || !['image/jpeg', 'image/png'].includes(file.type) || !file.size)
    throw new Error(invalid)
  if (file.size > 5 * 1024 * 1024) throw new Error('La photo ne doit pas dépasser 5 Mio.')
  if (typeof createImageBitmap !== 'function') throw new Error(unavailable)
  const bytes = await file.arrayBuffer().catch(() => {
    throw new Error('Impossible de lire ce fichier. Sélectionnez à nouveau la photo.')
  })
  checkHeader(new DataView(bytes), file.type)
  const image = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
    throw new Error(invalid)
  })
  try {
    const { width, height } = image
    checkSize(width, height)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = side
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error(unavailable)
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, side, side)
    ctx.imageSmoothingQuality = 'high'
    if (fit === 'contain') {
      const scale = side / Math.max(width, height)
      const w = width * scale
      const h = height * scale
      ctx.drawImage(image, (side - w) / 2, (side - h) / 2, w, h)
    } else {
      const crop = Math.min(width, height)
      ctx.drawImage(image, (width - crop) / 2, (height - crop) / 2, crop, crop, 0, 0, side, side)
    }
    const { data } = ctx.getImageData(0, 0, side, side)
    let rgb = ''
    for (let i = 0; i < data.length; i += 4)
      rgb += String.fromCharCode(data[i], data[i + 1], data[i + 2])
    return btoa(rgb)
  } finally {
    image.close()
  }
}

// 48 × 48 RGB bytes always encode without padding. Never interpret URLs or file formats here.
export function validProfileImage(pixels: string): boolean {
  return (
    typeof pixels === 'string' &&
    pixels.length === (rgbLength / 3) * 4 &&
    /^[A-Za-z0-9+/]+$/.test(pixels)
  )
}

export function paintProfileImage(canvas: HTMLCanvasElement, pixels: string): boolean {
  if (!validProfileImage(pixels)) return false
  const ctx = canvas.getContext('2d')
  if (!ctx) return false
  canvas.width = canvas.height = side
  const image = ctx.createImageData(side, side)
  const rgb = atob(pixels)
  for (let src = 0, dst = 0; src < rgbLength; src += 3, dst += 4) {
    image.data[dst] = rgb.charCodeAt(src)
    image.data[dst + 1] = rgb.charCodeAt(src + 1)
    image.data[dst + 2] = rgb.charCodeAt(src + 2)
    image.data[dst + 3] = 255
  }
  ctx.putImageData(image, 0, 0)
  return true
}
