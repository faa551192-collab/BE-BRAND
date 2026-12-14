/**
 * Organization identity form (Phase 22B, white label) — the org
 * owner edits the org's identity ONCE from org settings: logo,
 * colors (or a one-click ready theme), welcome line, login-page
 * style (branded / pull-lamp / cinematic for Be Brand only),
 * teacher signature, public links, and the public page switch.
 * The super admin sees and edits any org's identity from here,
 * including marking the brand org and hiding a public page.
 *
 * Uploaded logo/signature files are stored durably and survive
 * redeploys (the upload response carries ephemeral: false); a
 * hosted link (logo_url) is the alternative when the image lives
 * outside the platform.
 */
import { useState, type FormEvent } from 'react'
import { Lightbulb } from 'lucide-react'
import { toast } from 'sonner'
import { uploadWithProgress } from '../lib/api'
import { useUpdateOrgIdentity } from '../lib/queries-admin'
import {
  UnsupportedImageError,
  resizeImageFile,
} from '../lib/imageUpload'
import { apiErrorLabel, useLang, type TranslationKey } from '../lib/i18n'
import type { Organization } from '../lib/types'
import {
  DEFAULT_ORG_COLORS,
  THEME_PRESETS,
  THEME_PRESET_IDS,
  landingUrl,
  logoSrc,
  normalizeHex,
  readableTextOn,
  type ThemePresetId,
} from '../lib/whiteLabel'
import {
  Button,
  Card,
  ErrorBox,
  Field,
  Input,
  Select,
} from '../components/ui'
import { UploadField } from './UploadField'
import { cn } from '../lib/utils'

const LINK_KEYS = [
  'whatsapp',
  'facebook',
  'youtube',
  'telegram',
  'phone',
  'location',
] as const

type LinkKey = (typeof LINK_KEYS)[number]

const LINK_LABEL: Record<LinkKey, TranslationKey> = {
  whatsapp: 'orgLinkWhatsapp',
  facebook: 'orgLinkFacebook',
  youtube: 'orgLinkYoutube',
  telegram: 'orgLinkTelegram',
  phone: 'orgLinkPhone',
  location: 'orgLinkLocation',
}

/** A small static preview of the login look being picked — the
 * real page is one click away (the preview link below it). */
function LoginThemePreview({
  theme,
  name,
  primary,
  logo,
}: {
  theme: string
  name: string
  primary: string
  logo: string | null
}) {
  const { t } = useLang()
  // Owner-typed primary: normalize before it fills anything, and
  // pick the initial's text color by real contrast (a peach/gold
  // primary with hardcoded white text was ~1.6:1 — invisible).
  const primaryFill = normalizeHex(primary) ?? DEFAULT_ORG_COLORS.primary
  if (theme === 'lamp') {
    return (
      <div className="relative flex h-28 items-end justify-center overflow-hidden rounded-[2rem] bg-background">
        <span
          className="absolute start-1/2 top-0 h-10 w-px bg-faint"
          aria-hidden="true"
        />
        {/* Lit-bulb art uses the lamp tokens (same art as the login
            lamp preview), not raw amber. */}
        <span
          className="absolute start-1/2 top-10 h-4 w-4 -translate-x-1/2 rounded-full bg-lamp-on shadow-[0_0_18px_6px_var(--lamp-on)]"
          aria-hidden="true"
        />
        <span className="mb-3 flex items-center gap-1 rounded-full border border-border bg-surface px-3 py-1 text-xs text-text">
          <Lightbulb className="h-3.5 w-3.5 text-lamp-icon" />
          {t.orgLoginThemeLamp}
        </span>
      </div>
    )
  }
  if (theme === 'cinematic') {
    return (
      <div className="flex h-28 flex-col items-center justify-center overflow-hidden rounded-[2rem] bg-background">
        <span className="text-2xl font-black tracking-tight text-text">
          BE BRAND<span className="text-accent">.</span>
        </span>
        <span className="mt-1 text-xs text-faint">{t.orgLoginThemeCinematic}</span>
      </div>
    )
  }
  return (
    <div className="flex h-28 flex-col items-center justify-center rounded-xl border border-border bg-surface">
      {logo ? (
        <img
          src={logo}
          alt={name}
          className="h-10 w-10 rounded-full object-cover"
        />
      ) : (
        <span
          className="flex h-10 w-10 items-center justify-center rounded-full text-lg font-black"
          style={{
            backgroundColor: primaryFill,
            color: readableTextOn(primaryFill),
          }}
          aria-hidden="true"
        >
          {name.trim().charAt(0) || 'B'}
        </span>
      )}
      <span className="mt-2 text-sm font-bold text-text">{name}</span>
      <span
        className="mt-2 h-2 w-24 rounded-full"
        style={{ backgroundColor: primaryFill }}
        aria-hidden="true"
      />
    </div>
  )
}

/** Phone-first image field (owner: «خلي الرفع من التليفون مش من
 * link»): big tap target + prominent preview FIRST; the hosted
 * link is a collapsed secondary option below. The image is
 * shrunk on the phone (resizeImageFile) before it is uploaded. */
function PhoneImageField({
  label,
  preview,
  previewAlt,
  placeholder,
  onUpload,
  formatUploadError,
  urlValue,
  onUrlChange,
  urlLabel,
  urlHint,
  orPasteLabel,
  note,
  widePreview = false,
}: {
  label: string
  preview: string | null
  previewAlt: string
  placeholder: string
  onUpload: (file: File, onProgress: (pct: number) => void) => Promise<void>
  formatUploadError: (err: unknown) => string
  urlValue: string
  onUrlChange: (value: string) => void
  urlLabel: string
  urlHint?: string
  orPasteLabel: string
  note?: string
  widePreview?: boolean
}) {
  const [urlOpen, setUrlOpen] = useState(!!urlValue)
  return (
    <div>
      <div className="flex flex-wrap items-start gap-4">
        {preview ? (
          <img
            key={preview}
            src={preview}
            alt={previewAlt}
            className={
              widePreview
                ? 'h-20 w-40 max-w-full rounded-xl border border-border bg-surface object-contain p-1'
                : 'h-24 w-24 shrink-0 rounded-2xl border border-border bg-surface object-cover'
            }
          />
        ) : (
          <span
            className={
              widePreview
                ? 'flex h-20 w-40 max-w-full items-center justify-center rounded-xl border border-dashed border-border bg-surface-muted text-2xl font-black text-muted'
                : 'flex h-24 w-24 shrink-0 items-center justify-center rounded-2xl border border-dashed border-border bg-surface-muted text-3xl font-black text-muted'
            }
            aria-hidden="true"
          >
            {placeholder}
          </span>
        )}
        <UploadField
          label={label}
          accept="image/*"
          hideDone
          className="min-w-56 flex-1"
          prepare={(f) => resizeImageFile(f, 512)}
          formatError={formatUploadError}
          onUpload={onUpload}
        />
      </div>
      {note && <p className="mt-2 text-xs text-muted">{note}</p>}
      <details
        className="mt-2"
        open={urlOpen}
        onToggle={(e) => setUrlOpen((e.target as HTMLDetailsElement).open)}
      >
        <summary className="flex min-h-12 cursor-pointer items-center text-sm font-medium text-accent">
          {orPasteLabel}
        </summary>
        <div className="mt-2">
          <Field label={urlLabel}>
            <Input
              value={urlValue}
              onChange={(e) => onUrlChange(e.target.value)}
              placeholder="https://…"
              dir="ltr"
              className="ltr text-left"
            />
          </Field>
          {urlHint && <p className="mt-1 text-xs text-muted">{urlHint}</p>}
        </div>
      </details>
    </div>
  )
}

export default function OrgIdentityForm({
  org,
  isSuperAdmin,
  onSaved,
}: {
  org: Organization
  isSuperAdmin: boolean
  onSaved: () => void
}) {
  const { t } = useLang()
  const saveIdentityM = useUpdateOrgIdentity()
  const [logoUrl, setLogoUrl] = useState(org.logo_url ?? '')
  const [primary, setPrimary] = useState(
    org.primary_color ?? DEFAULT_ORG_COLORS.primary,
  )
  const [accent, setAccent] = useState(
    org.accent_color ?? DEFAULT_ORG_COLORS.accent,
  )
  const [preset, setPreset] = useState<string>(org.theme_preset ?? 'custom')
  const [welcome, setWelcome] = useState(org.welcome_line ?? '')
  const [signatureUrl, setSignatureUrl] = useState(org.signature_url ?? '')
  const [signatureName, setSignatureName] = useState(org.signature_name ?? '')
  const [loginTheme, setLoginTheme] = useState(org.login_theme ?? 'branded')
  const [links, setLinks] = useState<Record<string, string>>({
    ...(org.public_links ?? {}),
  })
  const [landingPublic, setLandingPublic] = useState(
    org.landing_public ?? true,
  )
  const [brandOrg, setBrandOrg] = useState(org.is_brand_org ?? false)
  // The public endpoints for images just uploaded in this form
  // (the parent org row reloads only on save).
  const [uploadedLogo, setUploadedLogo] = useState<string | null>(null)
  const [uploadedSignature, setUploadedSignature] = useState<
    string | null
  >(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const canCinematic = brandOrg || org.is_brand_org
  // The effective logo mirrors the backend: the hosted link wins,
  // otherwise the uploaded file (just uploaded here, or the org's
  // stored upload) served from the public logo endpoint.
  const previewSignature = logoSrc(
    signatureUrl.trim() ||
      uploadedSignature ||
      (org.signature_upload_path
        ? `/api/v1/public/orgs/${org.slug}/signature`
        : null),
  )
  const previewLogo = logoSrc(
    logoUrl.trim() ||
      uploadedLogo ||
      (org.logo_upload_path ? `/api/v1/public/orgs/${org.slug}/logo` : null),
  )

  const applyPreset = (id: ThemePresetId) => {
    setPreset(id)
    setPrimary(THEME_PRESETS[id].primary)
    setAccent(THEME_PRESETS[id].accent)
  }

  const formatUploadError = (err: unknown): string =>
    err instanceof UnsupportedImageError
      ? t.imageUnsupported
      : err instanceof Error
        ? apiErrorLabel(t, err.message)
        : t.unknownError

  // The file arrives already shrunk on the phone (UploadField's
  // prepare = resizeImageFile, so a normal gallery photo passes
  // the server's 2 MB cap; HEIC gets plain Arabic guidance).
  // Throws on failure: UploadField keeps the file and offers
  // retry in place instead of a form-level error only.
  const uploadImage = async (
    kind: 'logo' | 'signature',
    file: File,
    onProgress: (pct: number) => void,
  ) => {
    setError(null)
    const form = new FormData()
    form.append('file', file)
    const res = await uploadWithProgress<{
      logo_url: string | null
      signature_url: string | null
      ephemeral: boolean
    }>(`/organizations/${org.id}/${kind}`, form, { onProgress })
    const url = kind === 'logo' ? res.logo_url : res.signature_url
    if (url) {
      // Cache-bust the preview only: a re-upload reuses the
      // same public URL, and the browser would show the old one.
      const busted = `${url}?v=${Date.now()}`
      if (kind === 'logo') {
        setUploadedLogo(busted)
        setLogoUrl('')
      } else {
        setUploadedSignature(busted)
        setSignatureUrl('')
      }
    }
    toast.success(
      kind === 'logo' ? t.orgLogoUploaded : t.orgSignatureUploaded,
    )
  }

  const save = async (e: FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setError(null)
    try {
      const cleanedLinks: Record<string, string> = {}
      for (const key of LINK_KEYS) {
        const v = (links[key] ?? '').trim()
        if (v) cleanedLinks[key] = v
      }
      // The mutation invalidates the org + platform queries;
      // onSaved still lets the Organizations page react.
      await saveIdentityM.mutateAsync({
        orgId: org.id,
        body: {
          logo_url: logoUrl.trim() || null,
          primary_color: primary,
          accent_color: accent,
          theme_preset: preset === 'custom' ? 'custom' : preset,
          welcome_line: welcome.trim() || null,
          signature_url: signatureUrl.trim() || null,
          signature_name: signatureName.trim() || null,
          login_theme: loginTheme,
          landing_public: landingPublic,
          ...(isSuperAdmin ? { is_brand_org: brandOrg } : {}),
          public_links: cleanedLinks,
        },
      })
      toast.success(t.orgIdentitySaved)
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setSaving(false)
    }
  }

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(landingUrl(org.slug))
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  return (
    <Card className="mb-6 p-5">
      <h2 className="font-bold text-text">{t.orgIdentityHeading}</h2>
      <p className="mt-1 text-sm text-muted">{t.orgIdentitySubtitle}</p>
      {isSuperAdmin && (
        <p className="mt-2 text-sm text-muted">{t.orgIdentitySuperAdminNote}</p>
      )}
      {!org.landing_public && (
        <p className="mt-2 text-sm text-danger">{t.orgLandingHiddenNote}</p>
      )}

      <form onSubmit={save} className="mt-4 space-y-5">
        {/* Logo — phone upload first, link secondary. */}
        <PhoneImageField
          label={t.orgLogoUpload}
          preview={previewLogo}
          previewAlt={org.name}
          placeholder={org.name.trim().charAt(0) || 'B'}
          onUpload={(f, pct) => uploadImage('logo', f, pct)}
          formatUploadError={formatUploadError}
          urlValue={logoUrl}
          onUrlChange={setLogoUrl}
          urlLabel={t.orgLogoUrl}
          urlHint={t.orgLogoUrlHint}
          orPasteLabel={t.orgLogoOrPasteLink}
          note={t.orgLogoUploadNote}
        />

        {/* Colors + preset */}
        <div>
          <Field label={t.orgThemePreset}>
            <Select
              value={preset}
              onChange={(e) => {
                const v = e.target.value
                if (v === 'custom') {
                  setPreset('custom')
                } else {
                  applyPreset(v as ThemePresetId)
                }
              }}
            >
              <option value="custom">{t.orgThemeCustom}</option>
              {THEME_PRESET_IDS.map((id) => (
                <option key={id} value={id}>
                  {t[
                    id === 'be-brand'
                      ? 'orgThemeBeBrand'
                      : id === 'heritage'
                        ? 'orgThemeHeritage'
                        : id === 'ocean'
                          ? 'orgThemeOcean'
                          : 'orgThemeSunset'
                  ] ?? id}
                </option>
              ))}
            </Select>
          </Field>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <Field label={t.orgPrimaryColor}>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={primary}
                  onChange={(e) => {
                    setPrimary(e.target.value)
                    setPreset('custom')
                  }}
                  className="h-12 w-12 shrink-0 cursor-pointer rounded-xl border border-border bg-surface"
                  aria-label={t.orgPrimaryColor}
                />
                <Input
                  value={primary}
                  onChange={(e) => {
                    setPrimary(e.target.value)
                    setPreset('custom')
                  }}
                  aria-label={t.orgPrimaryColor}
                  dir="ltr"
                  className="ltr text-left font-mono"
                />
              </div>
            </Field>
            <Field label={t.orgAccentColor}>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={accent}
                  onChange={(e) => {
                    setAccent(e.target.value)
                    setPreset('custom')
                  }}
                  className="h-12 w-12 shrink-0 cursor-pointer rounded-xl border border-border bg-surface"
                  aria-label={t.orgAccentColor}
                />
                <Input
                  value={accent}
                  onChange={(e) => {
                    setAccent(e.target.value)
                    setPreset('custom')
                  }}
                  aria-label={t.orgAccentColor}
                  dir="ltr"
                  className="ltr text-left font-mono"
                />
              </div>
            </Field>
          </div>
        </div>

        {/* Welcome line */}
        <Field label={t.orgWelcomeLine}>
          <Input
            value={welcome}
            onChange={(e) => setWelcome(e.target.value)}
            placeholder={t.orgWelcomeLinePlaceholder}
            maxLength={200}
          />
        </Field>

        {/* Login theme */}
        <div>
          <label className="mb-1 block text-sm font-medium text-text">
            {t.orgLoginTheme}
          </label>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {(
              [
                ['branded', t.orgLoginThemeBranded],
                ['lamp', t.orgLoginThemeLamp],
                ['cinematic', t.orgLoginThemeCinematic],
              ] as const
            ).map(([value, label]) => {
              const disabled = value === 'cinematic' && !canCinematic
              return (
                <label
                  key={value}
                  className={cn(
                    'flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm',
                    loginTheme === value
                      ? 'border-accent bg-surface-muted font-bold text-text'
                      : 'border-border text-muted',
                    disabled && 'opacity-50',
                  )}
                >
                  <input
                    type="radio"
                    name="login-theme"
                    value={value}
                    checked={loginTheme === value}
                    disabled={disabled}
                    onChange={() => setLoginTheme(value)}
                    className="accent-current"
                  />
                  {label}
                </label>
              )
            })}
          </div>
          <div className="mt-3">
            <LoginThemePreview
              theme={loginTheme}
              name={org.name}
              primary={primary}
              logo={previewLogo}
            />
            <a
              href={`/login?org=${org.slug}`}
              target="_blank"
              rel="noreferrer"
              className="mt-2 inline-flex min-h-12 items-center text-sm font-medium text-accent underline"
            >
              {t.orgLoginThemePreview} ↗
            </a>
          </div>
        </div>

        {/* Signature — phone upload first, link secondary. */}
        <div>
          <PhoneImageField
            label={t.orgSignatureUpload}
            preview={previewSignature}
            previewAlt={t.orgSignatureName}
            placeholder="✎"
            widePreview
            onUpload={(f, pct) => uploadImage('signature', f, pct)}
            formatUploadError={formatUploadError}
            urlValue={signatureUrl}
            onUrlChange={setSignatureUrl}
            urlLabel={t.orgSignatureUrl}
            orPasteLabel={t.orgLogoOrPasteLink}
            note={t.orgLogoUploadNote}
          />
          <div className="mt-3">
            <Field label={t.orgSignatureName}>
              <Input
                value={signatureName}
                onChange={(e) => setSignatureName(e.target.value)}
                maxLength={100}
              />
            </Field>
            <p className="mt-1 text-xs text-muted">{t.orgSignatureHint}</p>
          </div>
        </div>

        {/* Public links */}
        <div>
          <h3 className="mb-1 font-semibold text-text">
            {t.orgPublicLinksHeading}
          </h3>
          <p className="mb-3 text-xs text-muted">{t.orgPublicLinksHint}</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {LINK_KEYS.map((key) => (
              <Field key={key} label={t[LINK_LABEL[key]]}>
                <Input
                  value={links[key] ?? ''}
                  onChange={(e) =>
                    setLinks((prev) => ({ ...prev, [key]: e.target.value }))
                  }
                  placeholder={
                    key === 'phone'
                      ? '01xxxxxxxxx'
                      : key === 'location'
                        ? ''
                        : 'https://…'
                  }
                  dir="ltr"
                  className="ltr text-left"
                />
              </Field>
            ))}
          </div>
          <div className="mt-3 rounded-xl border border-border bg-surface-muted p-3 text-sm">
            <span className="font-medium text-text">{t.orgLandingLink}: </span>
            <span className="ltr font-mono text-xs" dir="ltr">
              /o/{org.slug}
            </span>
            <Button
              type="button"
              variant="secondary"
              onClick={() => void copyLink()}
              className="ms-3"
            >
              {copied ? t.orgLandingCopied : t.orgLandingCopy}
            </Button>
          </div>
        </div>

        {/* Switches */}
        <div className="space-y-2">
          <label className="flex min-h-12 cursor-pointer items-center gap-2 text-sm text-text">
            <input
              type="checkbox"
              checked={landingPublic}
              onChange={(e) => setLandingPublic(e.target.checked)}
              className="accent-current"
            />
            {t.orgLandingPublic}
          </label>
          {isSuperAdmin && (
            <label className="flex min-h-12 cursor-pointer items-center gap-2 text-sm text-text">
              <input
                type="checkbox"
                checked={brandOrg}
                onChange={(e) => setBrandOrg(e.target.checked)}
                className="accent-current"
              />
              Be Brand — {t.orgLoginThemeCinematic}
            </label>
          )}
        </div>

        {error && <ErrorBox message={error} />}
        <Button type="submit" disabled={saving}>
          {saving ? t.saving : t.save}
        </Button>
      </form>
    </Card>
  )
}
