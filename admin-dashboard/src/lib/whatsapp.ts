/**
 * WhatsApp helpers (Phase 18) — turn the phone numbers stored on a
 * student record into wa.me links.
 *
 * Egyptian mobiles are stored in all shapes: `01155795190`,
 * `+20 115 579 5190`, `201155795190`, `0115-579-5190`. wa.me wants
 * the international number with NO `+` and NO spaces:
 * `https://wa.me/201155795190`. A number that cannot be read as an
 * Egyptian mobile returns null instead of a broken link.
 */

/** Strip spaces, dashes, dots and parentheses from a raw number. */
function cleanDigits(raw: string): string {
  return raw.replace(/[\s\-().]/g, '')
}

/**
 * Normalize an Egyptian phone number to the wa.me form `20xxxxxxxxxx`
 * (country code + 10 digits, no `+`). Returns null when the input is
 * not a readable Egyptian mobile: after stripping the country/prefix
 * the remaining number must be exactly 10 digits starting with `1`
 * (i.e. the `01x` mobile prefix without the leading 0).
 *
 * Accepts: `01xxxxxxxxx`, `+20 1xxxxxxxxx`, `0020 1xxxxxxxxx`,
 * `20 1xxxxxxxxx`, and the same shapes with spaces/dashes.
 */
export function normalizeEgyptianPhone(
  raw: string | null | undefined,
): string | null {
  if (!raw) return null
  let digits = cleanDigits(raw)
  if (digits.startsWith('+')) digits = digits.slice(1)
  if (digits.startsWith('0020')) digits = digits.slice(4)
  else if (digits.startsWith('20') && digits.length === 12) digits = digits.slice(2)
  else if (digits.startsWith('0')) digits = digits.slice(1)
  if (!/^1\d{9}$/.test(digits)) return null
  return `20${digits}`
}

/**
 * `https://wa.me/<number>` — opens a chat with that number. With a
 * message, the text is prefilled. Returns null when the number is
 * not a readable Egyptian mobile.
 */
export function whatsappUrl(
  phone: string | null | undefined,
  message?: string,
): string | null {
  const normalized = normalizeEgyptianPhone(phone)
  if (!normalized) return null
  const base = `https://wa.me/${normalized}`
  return message ? `${base}?text=${encodeURIComponent(message)}` : base
}

/** `https://wa.me/?text=…` — opens WhatsApp with a prefilled message
 *  and lets the user pick the contact (no number known). */
export function whatsappShareUrl(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`
}
