import type { ComponentType, ReactNode } from 'react'
import { AlertCircle, Inbox, type LucideIcon } from 'lucide-react'
import { useLang } from '../lib/i18n'
import { classifyError } from '../lib/errors'
export type Moment = ComponentType<{ children: ReactNode; className?: string }>
export function PageSkeleton({ label }: { label?: string }) {
  return <div aria-label={label ?? 'loading'} aria-busy="true" className="page-skeleton">
    <div className="skel h-[150px] mb-5 !rounded-[32px]"/><div className="skel h-[54px] mb-4 !rounded-full"/>
    <div className="grid gap-3">{[0,1,2,3].map(i=><div key={i} className="skel h-[72px] !rounded-3xl"/>)}</div></div>
}

/** F4b empty-state teaching (Wave 2a): 48px token icon + 18px semibold
 *  simplified-Fusha title + what/why/next body + ONE primary CTA.
 *  Never a bare «لا يوجد بيانات». */
export function EmptyState({ icon: Icon = Inbox, title, body, cta }: {
  icon?: LucideIcon; title?: string; body?: string
  cta?: { label: string; onClick: () => void } }) {
  const { tx } = useLang()
  return <div className="soft-card empty-state" data-state="empty">
    <div aria-hidden className="empty-state-icon"><Icon size={24} strokeWidth={1.5}/></div>
    <p dir="auto" className="empty-state-title">{tx(title ?? 'لا شيء هنا بعد')}</p>
    <p dir="auto" className="empty-state-body">{tx(body ?? 'ستظهر العناصر هنا فور إضافتها. ابدأ بإضافة أول عنصر لتتابع كل شيء من مكان واحد.')}</p>
    {cta && <button type="button" className="btn btn-primary mt-5 min-h-12" onClick={cta.onClick}>{tx(cta.label)}</button>}
  </div>
}

/** F7b error recovery (Wave 2b): specific cause (what+why) and a
 *  specific fix button per kind — never a dead end, never generic.
 *  `error` may be a raw ApiError (classified centrally) or a plain
 *  message string from older callers. */
export function ErrorState({ error, reload }: { error: unknown; reload: () => void }) {
  const { lang } = useLang()
  const rec = typeof error === 'string'
    ? { kind: 'server' as const, title: error, body: '', actionLabel: lang === 'en' ? 'Try again' : 'حاول مرة أخرى' }
    : classifyError(error, lang)
  const act = rec.kind === 'permission'
    ? () => { if (history.length > 1) history.back(); else location.assign('/') }
    : reload
  return <div role="alert" data-state="error" data-error-kind={rec.kind} className="alert-mono p-6 text-center">
    <div aria-hidden className="mx-auto mb-3 h-12 w-12 rounded-full grid place-items-center"
      style={{ background: 'var(--bb-error-tint)', color: 'var(--bb-error-strong)' }}>
      <AlertCircle size={24} strokeWidth={1.5}/></div>
    <p dir="auto" className="font-bold text-lg mb-1">{rec.title}</p>
    {rec.body && <p dir="auto" className="text-muted font-semibold mb-4">{rec.body}</p>}
    <button type="button" className="btn btn-primary min-h-12" onClick={act}>{rec.actionLabel}</button></div>
}

export function States({loading,error,empty,reload,moments,skeleton,emptyTitle,emptyBody,emptyCta,emptyIcon,children}:{
 loading:boolean;error:unknown;empty?:boolean;reload:()=>void;
 moments?:{loading?:Moment;error?:Moment;empty?:Moment};skeleton?:'page'|'hero';
 emptyTitle?:string;emptyBody?:string;emptyIcon?:LucideIcon;
 emptyCta?:{label:string;onClick:()=>void};children:ReactNode}) {
  const {t}=useLang(); const Loading=moments?.loading; const ErrorMoment=moments?.error; const Empty=moments?.empty
  if(loading){const c=skeleton==='hero'?<div aria-busy="true" aria-label={t('loading')} data-state="loading" className="skel h-[196px] mb-4 !rounded-[32px]"/>:<PageSkeleton label={t('loading')}/>;return Loading?<Loading>{c}</Loading>:c}
  if(error){const c=<ErrorState error={error} reload={reload}/>
    return ErrorMoment?<ErrorMoment>{c}</ErrorMoment>:c}
  if(empty){const c=<EmptyState icon={emptyIcon} title={emptyTitle} body={emptyBody} cta={emptyCta}/>
    return Empty?<Empty>{c}</Empty>:c}
  return <>{children}</>
}
