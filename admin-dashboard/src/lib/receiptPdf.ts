// Real downloadable receipt PDF (Wave 2c W2.12), Arabic + English.
//
// The receipt is drawn on a canvas first — the browser shapes Arabic
// correctly there (a hand-built PDF text stream cannot) — then the
// JPEG is embedded as a DCTDecode image XObject in a minimal,
// valid one-page PDF. No library, no bundle cost beyond this chunk.
export interface ReceiptData {
  orgName: string
  receiptNumber: string
  studentName: string
  amountLabel: string
  dateLabel: string
  methodLabel: string
  remainingLabel: string
  lang: 'ar' | 'en'
}

const LABELS = {
  ar: { title: 'إيصال دفع', number: 'رقم الإيصال', student: 'الطالب',
    amount: 'المبلغ المدفوع', date: 'التاريخ', method: 'طريقة الدفع',
    remaining: 'المتبقي على الفاتورة', thanks: 'شكرًا لكم' },
  en: { title: 'Payment receipt', number: 'Receipt number',
    student: 'Student', amount: 'Amount paid', date: 'Date',
    method: 'Payment method', remaining: 'Remaining on invoice',
    thanks: 'Thank you' },
} as const

export function drawReceiptCanvas(d: ReceiptData): HTMLCanvasElement {
  const L = LABELS[d.lang]
  const rtl = d.lang === 'ar'
  const c = document.createElement('canvas')
  c.width = 1240; c.height = 1754 // A4 @150dpi
  const x = c.getContext('2d')!
  // Canvas cannot use CSS var(); read the live design tokens so the
  // receipt follows the role world and no raw hex enters the code.
  const cs = getComputedStyle(document.documentElement)
  const tok = (name: string, fallback: string) =>
    cs.getPropertyValue(name).trim() || fallback
  const white = tok('--bb-white', 'rgb(255,255,255)')
  const deep = tok('--w-primary-deep', 'rgb(18,59,42)')
  const muted = tok('--w-muted', 'rgb(91,107,98)')
  const ink = tok('--w-text', 'rgb(16,35,26)')
  const line = tok('--w-line', 'rgb(223,231,225)')
  x.fillStyle = white; x.fillRect(0, 0, c.width, c.height)
  x.fillStyle = deep; x.fillRect(0, 0, c.width, 240)
  x.fillStyle = white
  x.textAlign = rtl ? 'right' : 'left'
  const edge = rtl ? c.width - 90 : 90
  x.font = '700 64px Alexandria, Outfit, sans-serif'
  x.fillText(d.orgName, edge, 110)
  x.font = '600 44px Alexandria, Outfit, sans-serif'
  x.fillText(L.title, edge, 185)
  const rows: [string, string][] = [
    [L.number, d.receiptNumber],
    [L.student, d.studentName],
    [L.amount, d.amountLabel],
    [L.date, d.dateLabel],
    [L.method, d.methodLabel],
    [L.remaining, d.remainingLabel],
  ]
  let y = 400
  for (const [label, value] of rows) {
    x.fillStyle = muted
    x.font = '600 40px Alexandria, Outfit, sans-serif'
    x.textAlign = rtl ? 'right' : 'left'
    x.fillText(label, edge, y)
    x.fillStyle = ink
    x.font = '700 52px Alexandria, Outfit, sans-serif'
    x.textAlign = rtl ? 'left' : 'right'
    x.fillText(value, rtl ? 90 : c.width - 90, y)
    x.strokeStyle = line; x.lineWidth = 2
    x.beginPath(); x.moveTo(90, y + 36); x.lineTo(c.width - 90, y + 36)
    x.stroke()
    y += 150
  }
  x.fillStyle = muted
  x.font = '600 44px Alexandria, Outfit, sans-serif'
  x.textAlign = 'center'
  x.fillText(L.thanks, c.width / 2, y + 80)
  return c
}

export function jpegToPdf(jpeg: Uint8Array, w: number, h: number): Blob {
  const enc = new TextEncoder()
  const parts: Uint8Array[] = []
  const offsets: number[] = []
  let length = 0
  const push = (b: Uint8Array | string) => {
    const bytes = typeof b === 'string' ? enc.encode(b) : b
    parts.push(bytes); length += bytes.length
  }
  const obj = (n: number, body: string) => {
    offsets[n] = length
    push(`${n} 0 obj\n${body}\nendobj\n`)
  }
  push('%PDF-1.4\n')
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>')
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>')
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] ` +
    `/Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`)
  offsets[4] = length
  push(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${w} ` +
    `/Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 ` +
    `/Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`)
  push(jpeg)
  push('\nendstream\nendobj\n')
  const content = 'q 595 0 0 842 0 0 cm /Im0 Do Q'
  obj(5, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`)
  const xref = length
  push('xref\n0 6\n0000000000 65535 f \n')
  for (let n = 1; n <= 5; n++)
    push(`${String(offsets[n]).padStart(10, '0')} 00000 n \n`)
  push(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`)
  return new Blob(parts as BlobPart[], { type: 'application/pdf' })
}

export async function receiptPdfBlob(d: ReceiptData): Promise<Blob> {
  const canvas = drawReceiptCanvas(d)
  const jpeg = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      b => (b ? resolve(b) : reject(new Error('canvas'))),
      'image/jpeg', 0.92))
  const bytes = new Uint8Array(await jpeg.arrayBuffer())
  return jpegToPdf(bytes, canvas.width, canvas.height)
}

export async function downloadReceiptPdf(d: ReceiptData): Promise<void> {
  const blob = await receiptPdfBlob(d)
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `receipt-${d.receiptNumber}.pdf`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}
