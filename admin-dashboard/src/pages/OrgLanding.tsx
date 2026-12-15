/**
 * Public org landing page (Phase 22B, white label) — "الصفحة
 * الخاصة بي" at /o/<slug>. A public page (no login): the teacher's
 * links (WhatsApp, Facebook, YouTube, Telegram, phone, location),
 * groups + prices, and a "احجز مكانك" WhatsApp button.
 *
 * It shows ONLY the public fields the backend returns (name, logo,
 * colors, links, groups + prices, welcome line) — never student
 * data, fees, or attendance. A hidden page (super admin) or an
 * unknown slug renders a plain not-found state.
 */
import { Link, useParams } from 'react-router-dom'
import {
  Facebook,
  Globe,
  LogIn,
  MapPin,
  MessageCircle,
  Phone,
  Send,
  Youtube,
} from 'lucide-react'
import { gradeLabel, useLang } from '../lib/i18n'
import { formatMoney } from '../lib/format'
import { usePublicOrg } from '../lib/queries-student'
import { whatsappUrl } from '../lib/whatsapp'
import {
  ensureContrast,
  logoSrc,
  orgColors,
  readableTextOn,
  safeExternalHref,
} from '../lib/whiteLabel'
import { useTheme } from '../lib/theme'
import { BACKGROUND_HEX, ACCENT_HEX, SURFACE_HEX } from '../lib/tokenColors'
import { Card, ErrorBox, Spinner } from '../components/ui'

export default function OrgLanding() {
  const { t, lang } = useLang()
  const { resolved: resolvedTheme } = useTheme()
  const { slug } = useParams<{ slug: string }>()
  const { data, isPending, isError, refetch } = usePublicOrg(slug)

  if (isPending) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background">
        <Spinner />
      </div>
    )
  }

  if (isError) {
    // Never leak the raw (English) fetch error to a parent/student.
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background px-4">
        <div className="w-full max-w-md">
          <ErrorBox message={t.unknownError} onRetry={() => void refetch()} />
        </div>
      </div>
    )
  }

  if (!data) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-background px-4 text-center">
        <h1 className="text-xl font-bold text-text">{t.orgLandingNotFound}</h1>
        <Link to="/login" className="mt-4 inline-flex min-h-12 items-center text-sm font-semibold text-text underline-offset-4 hover:underline">
          {t.loginTitle}
        </Link>
      </div>
    )
  }

  const org = data.organization
  const colors = orgColors(org)
  const src = logoSrc(org.logo_url)
  const links = org.public_links ?? {}
  const bookPhone = links.phone || org.phone
  const bookUrl = bookPhone
    ? whatsappUrl(
        bookPhone,
        t.orgLandingBookMsg.replace('{org}', org.name),
      )
    : null

  // Owner-typed links: unsafe schemes (javascript:) never render.
  const safeLinks = {
    whatsapp: safeExternalHref(links.whatsapp),
    facebook: safeExternalHref(links.facebook),
    youtube: safeExternalHref(links.youtube),
    telegram: safeExternalHref(links.telegram),
    location: safeExternalHref(links.location),
  }
  const iconColor = ensureContrast(
    colors.primary,
    resolvedTheme === 'dark' ? SURFACE_HEX.dark : SURFACE_HEX.light,
    3,
  )
  const hasLinks = Boolean(
    safeLinks.whatsapp ||
      safeLinks.facebook ||
      safeLinks.youtube ||
      safeLinks.telegram ||
      bookPhone ||
      links.location ||
      org.address,
  )
  const linkButton = (
    href: string,
    label: string,
    icon: React.ReactNode,
    external = true,
  ) => (
    <a
      key={label}
      href={href}
      {...(external ? { target: '_blank', rel: 'noreferrer' } : {})}
      className="bb-chip flex min-h-12 items-center gap-3 rounded-full border border-border bg-surface px-5 py-3 text-sm font-medium text-text shadow-sm transition hover:border-accent"
    >
      <span className="shrink-0" style={{ color: iconColor }}>
        {icon}
      </span>
      <span className="min-w-0 break-words">{label}</span>
    </a>
  )

  return (
    <div className="min-h-dvh bg-background px-4 py-10">
      <div className="mx-auto w-full max-w-xl">
        {/* Header: dark hero, logo on a light disc, name in the
            org's own color (white label). */}
        <div className="bb-hero p-8 text-center">
          {src ? (
            <span className="bb-logo-disc mx-auto h-28 w-28 p-1">
              <img
                src={src}
                alt={org.name}
                className="h-full w-full rounded-full object-cover"
              />
            </span>
          ) : (
            <span
              className="mx-auto flex h-24 w-24 items-center justify-center rounded-full text-4xl font-black shadow"
              style={{
                backgroundColor: colors.primary,
                color: readableTextOn(colors.primary),
              }}
              aria-hidden="true"
            >
              {org.name.trim().charAt(0)}
            </span>
          )}
          <h1
            className="mt-4 break-words text-3xl font-black tracking-tight"
            style={{ color: ensureContrast(colors.primary, ACCENT_HEX) }}
          >
            {org.name}
          </h1>
          {org.welcome_line && (
            <p className="mt-2 break-words text-base text-muted">{org.welcome_line}</p>
          )}
          <div
            className="mx-auto mt-4 h-1 w-24 rounded"
            style={{ backgroundColor: colors.primary }}
            aria-hidden="true"
          />
        </div>

        {/* Links */}
        {hasLinks && (
        <div className="mt-8 space-y-2">
          {safeLinks.whatsapp &&
            linkButton(safeLinks.whatsapp, t.orgLinkWhatsapp, <MessageCircle className="h-5 w-5" />)}
          {safeLinks.facebook &&
            linkButton(safeLinks.facebook, t.orgLinkFacebook, <Facebook className="h-5 w-5" />)}
          {safeLinks.youtube &&
            linkButton(safeLinks.youtube, t.orgLinkYoutube, <Youtube className="h-5 w-5" />)}
          {safeLinks.telegram &&
            linkButton(safeLinks.telegram, t.orgLinkTelegram, <Send className="h-5 w-5" />)}
          {bookPhone &&
            linkButton(
              `tel:${bookPhone.replace(/[\s-]/g, '')}`,
              t.orgLinkPhone,
              <Phone className="h-5 w-5" />,
              false,
            )}
          {links.location &&
            (safeLinks.location
              ? linkButton(safeLinks.location, t.orgLinkLocation, <MapPin className="h-5 w-5" />)
              : (
                <div className="flex min-h-12 items-center gap-3 rounded-[1.5rem] border border-border bg-surface px-5 py-3 text-sm text-text shadow-sm">
                  <span className="shrink-0" style={{ color: iconColor }}>
                    <MapPin className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 break-words">{links.location}</span>
                </div>
              ))}
          {org.address && !links.location && (
            <div className="flex min-h-12 items-center gap-3 rounded-[1.5rem] border border-border bg-surface px-5 py-3 text-sm text-text shadow-sm">
              <span className="shrink-0" style={{ color: iconColor }}>
                <MapPin className="h-5 w-5" />
              </span>
              <span className="min-w-0 break-words">{org.address}</span>
            </div>
          )}
        </div>
        )}

        {/* Groups + prices */}
        <Card className="mt-8 p-5">
          <h2 className="font-bold text-text">{t.orgLandingGroups}</h2>
          {data.groups.length === 0 ? (
            <p className="mt-3 text-sm text-muted">{t.orgLandingNoGroups}</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {data.groups.map((g) => (
                <li
                  key={g.id}
                  className="flex min-h-12 items-center justify-between gap-3 rounded-[1.5rem] border border-border bg-background/60 px-4 py-3 text-sm"
                >
                  <span className="min-w-0 break-words font-medium text-text">
                    {g.name}
                    <span className="ms-2 text-muted">
                      {gradeLabel(t, g.grade_level)}
                    </span>
                  </span>
                  <span
                    className="shrink-0 text-end font-bold"
                    style={{
                      color: ensureContrast(
                        colors.primary,
                        resolvedTheme === 'dark' ? BACKGROUND_HEX.dark : BACKGROUND_HEX.light,
                      ),
                    }}
                  >
                    {g.price_piasters === null
                      ? t.orgLandingPriceOnRequest
                      : g.price_piasters === 0
                        ? t.orgLandingFree
                        : <><bdi>{formatMoney(g.price_piasters, lang)}</bdi> {t.orgLandingPerMonth}</>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {/* Book + login */}
        <div className="mt-8 space-y-3 text-center">
          {bookUrl ? (
            <a
              href={bookUrl}
              target="_blank"
              rel="noreferrer"
              className="bb-capsule bb-glow flex min-h-12 w-full items-center justify-center gap-2 rounded-full px-5 py-3 text-base font-extrabold shadow-lg"
              style={{
                backgroundColor: colors.primary,
                color: readableTextOn(colors.primary),
              }}
            >
              <MessageCircle className="h-5 w-5" /> {t.orgLandingBook}
            </a>
          ) : null}
          <div>
            <Link
              to={`/o/${org.slug}/login`}
              className="inline-flex min-h-12 items-center gap-1 text-sm font-semibold text-text underline-offset-4 hover:underline"
            >
              <LogIn className="h-4 w-4" /> {t.loginTitle}
            </Link>
          </div>
          <p className="flex items-center justify-center gap-1 text-xs text-faint">
            <Globe className="h-3.5 w-3.5" /> {t.orgPoweredBy}
          </p>
        </div>
      </div>
    </div>
  )
}
