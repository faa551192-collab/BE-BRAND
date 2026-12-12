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
import { useEffect, useState } from 'react'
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
import { formatEgp } from '../lib/types'
import { whatsappUrl } from '../lib/whatsapp'
import {
  fetchPublicOrg,
  logoSrc,
  orgColors,
  type PublicOrg,
} from '../lib/whiteLabel'
import { Card, ErrorBox, Spinner } from '../components/ui'

export default function OrgLanding() {
  const { t, lang } = useLang()
  const { slug } = useParams<{ slug: string }>()
  const [data, setData] = useState<PublicOrg | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!slug) return
    let cancelled = false
    fetchPublicOrg(slug)
      .then((d) => {
        if (!cancelled) setData(d)
      })
      .catch((err) => {
        if (!cancelled)
          setError(err instanceof Error ? err.message : t.unknownError)
      })
    return () => {
      cancelled = true
    }
  }, [slug, t.unknownError])

  if (data === undefined && !error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#faf9f7]">
        <Spinner />
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#faf9f7] px-4">
        <ErrorBox message={error} />
      </div>
    )
  }

  if (!data) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#faf9f7] px-4 text-center">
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
      className="flex min-h-12 items-center gap-3 rounded-xl border border-border bg-white px-4 py-3 text-sm font-medium text-text shadow-sm transition hover:border-accent"
    >
      <span style={{ color: colors.primary }}>{icon}</span>
      {label}
    </a>
  )

  return (
    <div className="min-h-screen bg-[#faf9f7] px-4 py-10">
      <div className="mx-auto w-full max-w-xl">
        {/* Header: logo + name in the org's own colors. */}
        <div className="text-center">
          {src ? (
            <img
              src={src}
              alt={org.name}
              className="mx-auto h-24 w-24 rounded-full object-cover shadow"
            />
          ) : (
            <span
              className="mx-auto flex h-24 w-24 items-center justify-center rounded-full text-4xl font-black text-white shadow"
              style={{ backgroundColor: colors.primary }}
              aria-hidden="true"
            >
              {org.name.trim().charAt(0)}
            </span>
          )}
          <h1
            className="mt-4 text-3xl font-black tracking-tight"
            style={{ color: colors.primary }}
          >
            {org.name}
          </h1>
          {org.welcome_line && (
            <p className="mt-2 text-base text-zinc-600">{org.welcome_line}</p>
          )}
          <div
            className="mx-auto mt-4 h-1 w-24 rounded"
            style={{ backgroundColor: colors.primary }}
            aria-hidden="true"
          />
        </div>

        {/* Links */}
        <div className="mt-8 space-y-2">
          {links.whatsapp &&
            linkButton(links.whatsapp, t.orgLinkWhatsapp, <MessageCircle className="h-5 w-5" />)}
          {links.facebook &&
            linkButton(links.facebook, t.orgLinkFacebook, <Facebook className="h-5 w-5" />)}
          {links.youtube &&
            linkButton(links.youtube, t.orgLinkYoutube, <Youtube className="h-5 w-5" />)}
          {links.telegram &&
            linkButton(links.telegram, t.orgLinkTelegram, <Send className="h-5 w-5" />)}
          {bookPhone &&
            linkButton(
              `tel:${bookPhone.replace(/[\s-]/g, '')}`,
              t.orgLinkPhone,
              <Phone className="h-5 w-5" />,
              false,
            )}
          {links.location &&
            (links.location.startsWith('http')
              ? linkButton(links.location, t.orgLinkLocation, <MapPin className="h-5 w-5" />)
              : (
                <div className="flex items-center gap-3 rounded-xl border border-border bg-white px-4 py-3 text-sm text-text shadow-sm">
                  <span style={{ color: colors.primary }}>
                    <MapPin className="h-5 w-5" />
                  </span>
                  {links.location}
                </div>
              ))}
          {org.address && !links.location && (
            <div className="flex items-center gap-3 rounded-xl border border-border bg-white px-4 py-3 text-sm text-text shadow-sm">
              <span style={{ color: colors.primary }}>
                <MapPin className="h-5 w-5" />
              </span>
              {org.address}
            </div>
          )}
        </div>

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
                  className="flex items-center justify-between rounded-xl border border-border px-3 py-2 text-sm"
                >
                  <span className="font-medium text-text">
                    {g.name}
                    <span className="ms-2 text-muted">
                      {gradeLabel(t, g.grade_level)}
                    </span>
                  </span>
                  <span className="font-bold" style={{ color: colors.primary }}>
                    {g.price_piasters === null
                      ? t.orgLandingPriceOnRequest
                      : g.price_piasters === 0
                        ? t.orgLandingFree
                        : <><bdi>{formatEgp(g.price_piasters, lang)}</bdi> {t.orgLandingPerMonth}</>}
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
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-base font-extrabold text-white shadow-lg"
              style={{ backgroundColor: colors.primary }}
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
          <p className="flex items-center justify-center gap-1 text-xs text-zinc-400">
            <Globe className="h-3.5 w-3.5" /> {t.orgPoweredBy}
          </p>
        </div>
      </div>
    </div>
  )
}
