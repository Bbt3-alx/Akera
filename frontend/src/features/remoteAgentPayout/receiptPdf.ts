import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib'
import type { AgentReceipt } from './operationDetails.ts'

const ink = rgb(0.06, 0.12, 0.25)
const primary = rgb(0.12, 0.27, 0.82)
const muted = rgb(0.3, 0.36, 0.48)
const line = rgb(0.86, 0.89, 0.94)
const white = rgb(1, 1, 1)

export async function receiptPdf(receipt: AgentReceipt) {
  const pdf = await PDFDocument.create()
  const page = pdf.addPage([595, 842])
  const regular = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  pdf.setTitle(receipt.title)
  pdf.setAuthor(receipt.company)

  function rule(y: number) {
    page.drawLine({ start: { x: 44, y }, end: { x: 551, y }, thickness: 0.7, color: line })
  }

  // Preserve names outside the built-in PDF alphabet using the browser's local fonts.
  async function value(text: string, baseline: number, width: number, font: PDFFont) {
    const clean = text.replace(/\s+/g, ' ').trim().normalize()
    const supported = new Set(font.getCharacterSet())
    if (Array.from(clean).every(char => supported.has(char.codePointAt(0)!))) {
      const size = Math.min(12, width / font.widthOfTextAtSize(clean, 1))
      if (size >= 10) {
        page.drawText(clean, { x: 551 - font.widthOfTextAtSize(clean, size), y: baseline, size, font, color: ink })
        return
      }
    }

    const canvas = document.createElement('canvas')
    canvas.width = width * 4
    canvas.height = 48 * 4
    const ctx = canvas.getContext('2d')!
    ctx.scale(4, 4)
    ctx.font = '600 11px Inter, sans-serif'
    ctx.textAlign = 'right'
    ctx.fillStyle = '#101f40'
    const lines = ['']
    for (const char of clean) {
      const last = lines.length - 1
      if (ctx.measureText(lines[last] + char).width > width - 2) lines.push(char)
      else lines[last] += char
    }
    if (lines.length > 4) throw new Error('Texte trop long pour le reçu')
    lines.forEach((part, index) => ctx.fillText(part, width - 1, 10 + 12 * index))
    const image = await pdf.embedPng(canvas.toDataURL())
    page.drawImage(image, { x: 551 - width, y: baseline - 38 + 6 * (lines.length - 1), width, height: 48 })
  }

  page.drawText('Akera', { x: 44, y: 773, size: 23, font: bold, color: primary })
  await value(receipt.company, 777, 350, bold)
  rule(749)
  page.drawText(receipt.title, { x: 44, y: 694, size: 26, font: bold, color: ink })
  page.drawRectangle({ x: 44, y: 561, width: 507, height: 98, color: ink })
  page.drawText('Montant', { x: 65, y: 625, size: 12, font: regular, color: white })
  page.drawText(receipt.amount.replace(/\s/g, ' '), { x: 65, y: 587, size: 26, font: bold, color: white })
  for (const [index, [label, content]] of receipt.fields.entries()) {
    const y = 505 - 62 * index
    page.drawText(label, { x: 44, y, size: 11, font: regular, color: muted })
    await value(content, y, 330, bold)
    rule(y - 26)
  }
  page.drawText('Conservez cette référence pour toute demande concernant cette opération.', {
    x: 44, y: 73, size: 10, font: regular, color: muted,
  })
  return pdf.save()
}

export async function downloadAgentReceipt(receipt: AgentReceipt) {
  const bytes = await receiptPdf(receipt)
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `Akera-recu-${receipt.reference.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 80)}.pdf`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 30000)
}
