/** Phase 23A widgets: dictionary tap-text, support button, voice
 * feedback recorder/player, today digest banner, push opt-in. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Bell, HelpCircle, Mic, Square } from 'lucide-react'
import { Button, Card, Field, Input, Spinner, Textarea } from './ui'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from './ui/dialog'
import { apiErrorLabel, fmt, useLang } from '../lib/i18n'
import { lookupWord } from '../lib/dictionary'
import { API_URL } from '../lib/api'
import {
  createTicket, enablePush, fetchPushStatus, fetchTodayDigest,
  listMyTickets, listVoiceFeedback, pushSupported, uploadVoiceFeedback,
  voiceAudioUrl, type SupportTicket, type TodayDigest, type VoiceFeedback,
} from '../lib/phase23a'

/** Tap any English word → Arabic meaning (bundled dictionary). */
export function DictionaryText({ text }: { text: string }) {
  const { t } = useLang()
  const [picked, setPicked] = useState<{ word: string; meaning: string | null } | null>(null)
  if (!/[A-Za-z]/.test(text)) return <>{text}</>
  return (
    <span>
      {text.split(/(\s+)/).map((part, i) =>
        /^[A-Za-z][A-Za-z'-]*$/.test(part) ? (
          <button key={i} type="button" className="underline decoration-dotted underline-offset-2"
            onClick={() => setPicked({ word: part, meaning: lookupWord(part) })}>
            {part}
          </button>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
      {picked && (
        <span className="ms-2 rounded-lg bg-accent-soft px-2 py-0.5 text-sm" role="status">
          <bdi dir="ltr">{picked.word}</bdi>: {picked.meaning ?? t.dictionaryNotFound}
        </span>
      )}
    </span>
  )
}

export function SupportButton({ orgId }: { orgId: string }) {
  const { t } = useLang()
  const [open, setOpen] = useState(false)
  const [tickets, setTickets] = useState<SupportTicket[]>([])
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => {
    try { setTickets(await listMyTickets(orgId)) } catch { setTickets([]) }
  }, [orgId])
  useEffect(() => { if (open) void load() }, [open, load])
  const send = async () => {
    setBusy(true)
    try {
      await createTicket(orgId, subject.trim(), message.trim())
      setSubject(''); setMessage('')
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally { setBusy(false) }
  }
  return (
    <>
      <button type="button" aria-label={t.support} onClick={() => setOpen(true)}
        className="fixed bottom-28 end-3 z-30 flex h-12 w-12 opacity-90 items-center justify-center rounded-full border border-border bg-surface/95 text-muted shadow-md hover:text-text lg:bottom-6">
        <HelpCircle className="h-6 w-6" />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>{t.support}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <Field label={t.supportSubject}>
              <Input value={subject} onChange={(e) => setSubject(e.target.value)} />
            </Field>
            <Field label={t.supportMessage}>
              <Textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={3} />
            </Field>
            <Button disabled={busy || !subject.trim() || !message.trim()} onClick={() => void send()}>
              {t.supportSend}
            </Button>
            <h3 className="font-bold">{t.supportMine}</h3>
            {tickets.length === 0 ? <p className="text-sm text-muted">{t.supportNoTickets}</p>
              : tickets.map((tk) => (
                <Card key={tk.id} className="p-3">
                  <p className="font-semibold">{tk.subject} <span className="text-xs text-muted">({tk.status === 'open' ? t.ticketOpen : tk.status === 'in_progress' ? t.ticketInProgress : tk.status === 'resolved' ? t.ticketResolved : t.auditActionOther})</span></p>
                  <p className="text-sm">{tk.message}</p>
                  {tk.reply && <p className="mt-1 text-sm"><b>{t.supportReply}:</b> {tk.reply}</p>}
                </Card>
              ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

export function VoiceFeedbackWidget({ orgId, homeworkSubmissionId, canRecord }: {
  orgId: string; homeworkSubmissionId: string; canRecord: boolean
}) {
  const { t } = useLang()
  const [items, setItems] = useState<VoiceFeedback[]>([])
  const [recording, setRecording] = useState(false)
  const recorder = useRef<MediaRecorder | null>(null)
  const chunks = useRef<Blob[]>([])
  const load = useCallback(async () => {
    try { setItems(await listVoiceFeedback(orgId, homeworkSubmissionId)) } catch { setItems([]) }
  }, [orgId, homeworkSubmissionId])
  useEffect(() => { void load() }, [load])

  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const rec = new MediaRecorder(stream)
      chunks.current = []
      rec.ondataavailable = (e) => chunks.current.push(e.data)
      rec.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop())
        const blob = new Blob(chunks.current, { type: rec.mimeType || 'audio/webm' })
        try {
          await uploadVoiceFeedback(orgId, homeworkSubmissionId, blob)
          await load()
        } catch (err) {
          toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
        }
      }
      recorder.current = rec
      rec.start()
      setRecording(true)
    } catch {
      toast.error(t.unknownError)
    }
  }
  const stop = () => { recorder.current?.stop(); setRecording(false) }
  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold">{t.voiceFeedback}</p>
      {items.map((v) => (
        <audio key={v.id} controls preload="none"
          src={`${API_URL}${voiceAudioUrl(orgId, v.id)}`} className="w-full" />
      ))}
      {canRecord && (
        <>
          <Button type="button" onClick={() => (recording ? stop() : void start())}>
            {recording ? <Square className="me-1 h-4 w-4" /> : <Mic className="me-1 h-4 w-4" />}
            {recording ? t.voiceStopSend : t.voiceRecord}
          </Button>
          <p className="text-xs text-muted">{t.voiceStoredNote}</p>
        </>
      )}
    </div>
  )
}

export function TodayDigestBanner({ orgId }: { orgId: string }) {
  const { t } = useLang()
  const [digest, setDigest] = useState<TodayDigest | null>(null)
  useEffect(() => {
    fetchTodayDigest(orgId).then(setDigest).catch(() => setDigest(null))
  }, [orgId])
  if (!digest || digest.items.length === 0) return null
  return (
    <Card className="mb-4 p-4" >
      <h2 className="mb-2 font-bold">{t.todayDigest}</h2>
      <ul className="space-y-1 text-sm">
        {digest.items.map((item, i) => (
          <li key={i}>
            {item.kind === 'session' && `🕐 ${item.time ?? ''} ${item.title ?? ''}`}
            {item.kind === 'exam' && `${t.calendarExam}: ${item.title ?? ''}`}
            {item.kind === 'homework_due' && `${t.calendarHomework}: ${item.title ?? ''}`}
            {item.kind === 'ungraded' && fmt(t.digestUngraded, { count: item.count ?? 0 })}
            {item.kind === 'fees_due' && fmt(t.digestFeesDue, { count: item.count ?? 0 })}
          </li>
        ))}
      </ul>
    </Card>
  )
}

export function PushOptIn({ orgId }: { orgId: string }) {
  const { t } = useLang()
  const [state, setState] = useState<'loading' | 'off' | 'ready' | 'enabled' | 'unsupported'>('loading')
  useEffect(() => {
    if (!pushSupported()) { setState('unsupported'); return }
    fetchPushStatus(orgId)
      .then((s) => setState(s.enabled ? 'ready' : 'off'))
      .catch(() => setState('off'))
  }, [orgId])
  if (state === 'loading') return <Spinner />
  return (
    <Card className="p-4">
      <h2 className="mb-1 flex items-center gap-2 font-bold"><Bell className="h-5 w-5" />{t.pushTitle}</h2>
      {state === 'off' && <p className="text-sm text-muted">{t.pushOff}</p>}
      {state === 'unsupported' && <p className="text-sm text-muted">{t.pushUnsupported}</p>}
      {state === 'enabled' && <p className="text-sm">{t.pushEnabled}</p>}
      {state === 'ready' && (
        <Button onClick={() => void enablePush(orgId).then((r) => {
          if (r === 'enabled') setState('enabled')
          else if (r === 'off') setState('off')
          else if (r === 'unsupported') setState('unsupported')
        })}>{t.pushEnable}</Button>
      )}
    </Card>
  )
}
