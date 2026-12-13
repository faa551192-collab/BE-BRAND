/**
 * QR SVG guard: qr_svg is server-generated (segno paths only), but it
 * reaches dangerouslySetInnerHTML, so never trust the string blindly.
 * A segno SVG is one <svg> with <path>/<rect> geometry and no text,
 * links, or handlers. Anything else (script, foreignObject, on*
 * attributes, javascript: URLs, external refs) is dropped whole —
 * a missing QR beats an XSS hole in a teacher's session.
 */
export function safeQrSvg(svg: string | null | undefined): string {
  if (!svg) return ''
  const s = svg.trim()
  if (!/^<svg[\s>]/i.test(s) || !/<\/svg>$/i.test(s)) return ''
  if (
    /<\s*(script|foreignobject|iframe|object|embed|a|image|use|animate|set)\b/i.test(s) ||
    /\son\w+\s*=/i.test(s) ||
    /(?:href|xlink:href|src)\s*=/i.test(s) ||
    /javascript\s*:/i.test(s) ||
    /url\s*\(/i.test(s)
  ) {
    return ''
  }
  return s
}
