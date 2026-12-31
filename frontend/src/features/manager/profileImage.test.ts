import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { paintProfileImage, readProfileImage, validProfileImage } from './profileImage'

// Header fixtures only. No system image codecs, remote files or canvas dependencies.
function png(width = 96, height = 72) {
  const data = new DataView(new ArrayBuffer(33))
  data.setUint32(0, 0x89504e47)
  data.setUint32(4, 0x0d0a1a0a)
  data.setUint32(8, 13)
  data.setUint32(12, 0x49484452)
  data.setUint32(16, width)
  data.setUint32(20, height)
  return new File([data.buffer], 'photo.png', { type: 'image/png' })
}

function jpeg(width = 96, height = 72) {
  const header = Uint8Array.of(
    0xff,
    0xd8,
    0xff,
    0xe1,
    0,
    4,
    0xaa,
    0xbb,
    0xff,
    0xc2,
    0,
    11,
    8,
    height >> 8,
    height,
    width >> 8,
    width,
    1,
    1,
    0x11,
    0,
  )
  return new File([header], 'photo.jpg', { type: 'image/jpeg' })
}

const bitmap = { width: 96, height: 72, close: vi.fn() }
const decode = vi.fn()
const rgba = new Uint8ClampedArray(48 * 48 * 4)
const ctx = {
  fillRect: vi.fn(),
  fillStyle: '',
  drawImage: vi.fn(),
  getImageData: () => ({ data: rgba }),
  createImageData: () => ({ data: new Uint8ClampedArray(rgba.length) }),
  putImageData: vi.fn(),
}
const canvas = { getContext: () => ctx } as unknown as HTMLCanvasElement

beforeEach(() => {
  vi.clearAllMocks()
  decode.mockResolvedValue(bitmap)
  vi.stubGlobal('createImageBitmap', decode)
  vi.stubGlobal('document', { createElement: () => canvas })
})
afterEach(() => {
  vi.unstubAllGlobals()
})

it('conserve toute la largeur du logo sur fond blanc sans étirer son dessin', async () => {
  await readProfileImage(png(), 'contain')
  expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 48, 48)
  expect(ctx.drawImage).toHaveBeenCalledWith(bitmap, 0, 6, 48, 36)
  expect(bitmap.close).toHaveBeenCalled()
})

it('recadre au centre, aplatit sur fond blanc et ne conserve que les pixels RVB', async () => {
  const file = png()
  rgba.set([0, 1, 255, 255])
  rgba.set([12, 130, 0, 255], rgba.length - 4)
  const pixels = await readProfileImage(file)
  expect(decode).toHaveBeenCalledWith(file, { imageOrientation: 'from-image' })
  expect(ctx.fillStyle).toBe('#fff')
  expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 48, 48)
  expect(ctx.drawImage).toHaveBeenCalledWith(bitmap, 12, 0, 72, 72, 0, 0, 48, 48)
  expect(bitmap.close).toHaveBeenCalledOnce()
  expect(pixels).toHaveLength(9216)
  expect(atob(pixels)).toHaveLength(6912)
  expect(validProfileImage(pixels)).toBe(true)
  expect(paintProfileImage(canvas, pixels)).toBe(true)
  const { data } = ctx.putImageData.mock.calls[0][0]
  expect([...data.slice(0, 4)]).toEqual([0, 1, 255, 255])
  expect([...data.slice(-4)]).toEqual([12, 130, 0, 255])
  expect([canvas.width, canvas.height]).toEqual([48, 48])
})

it('respecte l’orientation renvoyée par le décodeur après lecture de l’en-tête JPEG', async () => {
  const portrait = { ...bitmap, width: 72, height: 96 }
  decode.mockResolvedValueOnce(portrait)
  await readProfileImage(jpeg())
  expect(ctx.drawImage).toHaveBeenCalledWith(portrait, 0, 12, 72, 72, 0, 0, 48, 48)
})

it('refuse les faux formats, SVG et fichiers tronqués avant tout décodage', async () => {
  for (const file of [
    new File(['<svg/>'], 'photo.svg', { type: 'image/svg+xml' }),
    new File(['<svg/>'], 'photo.png', { type: 'image/png' }),
    new File([png()], 'photo.jpg', { type: 'image/jpeg' }),
    new File([jpeg().slice(0, 15)], 'photo.jpg', { type: 'image/jpeg' }),
    new File([], 'vide.jpg', { type: 'image/jpeg' }),
    png(0, 50),
  ])
    await expect(readProfileImage(file)).rejects.toThrow('PNG ou JPEG')
  expect(decode).not.toHaveBeenCalled()
})

it('borne la taille compressée et les dimensions avant et après décodage', async () => {
  const large = new File([new ArrayBuffer(5 * 1024 * 1024 + 1)], 'photo.png', { type: 'image/png' })
  await expect(readProfileImage(large)).rejects.toThrow('5 Mio')
  await expect(readProfileImage(png(8193, 5))).rejects.toThrow('pixels')
  await expect(readProfileImage(jpeg(5000, 5000))).rejects.toThrow('pixels')
  expect(decode).not.toHaveBeenCalled()
  decode.mockResolvedValueOnce({ ...bitmap, height: 9000 })
  await expect(readProfileImage(jpeg())).rejects.toThrow('pixels')
  expect(bitmap.close).toHaveBeenCalledOnce()
})

it('ne propage pas les détails internes d’un décodage impossible', async () => {
  decode.mockRejectedValueOnce(new Error('codec error'))
  await expect(readProfileImage(png())).rejects.toThrow('PNG ou JPEG')
})

it('refuse les URL, les espaces, le remplissage et les longueurs incorrectes', () => {
  for (const data of [
    '',
    'A'.repeat(9215),
    'A'.repeat(9217),
    'A'.repeat(9215) + '=',
    'A'.repeat(9215) + '\n',
    'https://example.test'.padEnd(9216, 'A'),
  ]) {
    expect(validProfileImage(data)).toBe(false)
    expect(paintProfileImage(canvas, data)).toBe(false)
  }
  expect(ctx.putImageData).not.toHaveBeenCalled()
})
