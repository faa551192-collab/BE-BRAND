/**
 * Phone-first image upload (logo 404 fix batch):
 * - resize helper: big phone photos shrink to ≤512, small files
 *   pass through, HEIC/unsupported throws the typed error.
 * - OrgIdentityForm order: «ارفع الشعار من التليفون» big tap
 *   button + preview FIRST, paste-a-link collapsed below it;
 *   signature gets the same phone upload. Mobile: the button is
 *   full-width-flexible with a ≥48px target, preview capped.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import OrgIdentityForm from '../components/OrgIdentityForm'
import { LanguageProvider } from '../lib/i18n'
import {
  UnsupportedImageError,
  isHeic,
  resizeImageFile,
  scaledDimensions,
} from '../lib/imageUpload'
import type { Organization } from '../lib/types'

afterEach(() => vi.restoreAllMocks())

describe('scaledDimensions', () => {
  it('fits inside the cap, keeps aspect, never upscales', () => {
    expect(scaledDimensions(4000, 3000, 512)).toEqual({
      width: 512,
      height: 384,
    })
    expect(scaledDimensions(300, 4000, 512)).toEqual({
      width: 38,
      height: 512,
    })
    expect(scaledDimensions(200, 100, 512)).toEqual({
      width: 200,
      height: 100,
    })
  })
})

describe('resizeImageFile', () => {
  it('rejects HEIC by type and by extension', async () => {
    expect(isHeic(new File([], 'a.heic', { type: '' }))).toBe(true)
    await expect(
      resizeImageFile(new File(['x'], 'a.heic', { type: 'image/heic' })),
    ).rejects.toBeInstanceOf(UnsupportedImageError)
    await expect(
      resizeImageFile(new File(['x'], 'a.bmp', { type: 'image/bmp' })),
    ).rejects.toBeInstanceOf(UnsupportedImageError)
  })

  it('passes a small supported image through untouched', async () => {
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => ({ width: 200, height: 100, close: vi.fn() })),
    )
    const file = new File(['png-bytes'], 'logo.png', { type: 'image/png' })
    await expect(resizeImageFile(file, 512)).resolves.toBe(file)
  })

  it('passes an undecodable small file through for server validation', async () => {
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => {
        throw new Error('decode failed')
      }),
    )
    const file = new File(['png-bytes'], 'hw.png', { type: 'image/png' })
    await expect(resizeImageFile(file, 1600, 10 * 1024 * 1024)).resolves.toBe(
      file,
    )
    // …but an undecodable file over the byte cap still fails typed.
    const big = new File([new Uint8Array(100)], 'hw.png', {
      type: 'image/png',
    })
    await expect(resizeImageFile(big, 512, 10)).rejects.toBeInstanceOf(
      UnsupportedImageError,
    )
  })

  it('shrinks a big phone photo to a ≤512 JPEG', async () => {
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => ({ width: 4000, height: 3000, close: vi.fn() })),
    )
    const drawImage = vi.fn()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage,
    } as never)
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      function (this: HTMLCanvasElement, cb: BlobCallback, type?: string) {
        expect(this.width).toBe(512)
        expect(this.height).toBe(384)
        cb(new Blob(['small'], { type }))
      } as never,
    )
    const big = new File([new Uint8Array(10)], 'photo.jpg', {
      type: 'image/jpeg',
    })
    const out = await resizeImageFile(big, 512)
    expect(out.type).toBe('image/jpeg')
    expect(out.name).toBe('photo.jpg')
    expect(drawImage).toHaveBeenCalled()
  })
})

const ORG = {
  id: 'o1',
  name: 'سنتر النور',
  slug: 'al-nour',
  phone: null,
  address: null,
  subscription_status: 'trial',
  settings: {},
  logo_url: null,
  logo_upload_path: null,
  primary_color: null,
  accent_color: null,
  welcome_line: null,
  signature_url: null,
  signature_upload_path: null,
  signature_name: null,
  login_theme: 'branded',
  theme_preset: null,
  landing_public: true,
  is_brand_org: false,
  public_links: {},
} as Organization

describe('OrgIdentityForm phone-first order', () => {
  it('upload button + preview come before the collapsed link', () => {
    const { container } = render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <LanguageProvider>
          <OrgIdentityForm org={ORG} isSuperAdmin={false} onSaved={vi.fn()} />
        </LanguageProvider>
      </QueryClientProvider>,
    )
    const upload = screen.getByText('ارفع الشعار من التليفون')
    const paste = screen.getAllByText('أو الصق رابط صورة')[0]
    // DOM order: upload first, link option after it.
    expect(
      upload.compareDocumentPosition(paste) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    // The link is collapsed by default (no hosted link set).
    const details = paste.closest('details')
    expect(details?.open).toBe(false)
    // ≥48px tap target (UploadField dropzone min-h-14), flexible
    // width (no mobile overflow).
    const dropzone = upload.closest('[role="button"]')
    expect(dropzone?.className).toContain('min-h-14')
    expect(dropzone?.parentElement?.className).toContain('flex-1')
    // Signature has its own phone upload too.
    expect(
      screen.getByText('ارفع صورة التوقيع من التليفون'),
    ).toBeTruthy()
    // No native unstyled file inputs are visible.
    container
      .querySelectorAll('input[type="file"]')
      .forEach((el) => expect(el.className).toContain('hidden'))
  })
})
