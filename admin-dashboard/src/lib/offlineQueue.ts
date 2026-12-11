/**
 * Phase 23A offline attendance queue. Queued attendance POSTs live in
 * IndexedDB (NOT the service-worker cache — Phase 21 privacy fix:
 * API responses are never cached) and replay in order on reconnect.
 * Falls back to in-memory when IndexedDB is unavailable (tests/old
 * browsers); replay logic is identical.
 */
export interface QueuedAttendance {
  id: string
  organizationId: string
  groupId: string
  sessionDate: string
  records: { student_id: string; status: string }[]
  queuedAt: number
}

const DB_NAME = 'be-brand-offline'
const STORE = 'attendance-queue'
let memory: QueuedAttendance[] = []

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve(null)
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' })
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => resolve(null)
  })
}

async function idbAll(): Promise<QueuedAttendance[] | null> {
  const db = await openDb()
  if (!db) return null
  return new Promise((resolve) => {
    const req = db.transaction(STORE).objectStore(STORE).getAll()
    req.onsuccess = () => resolve((req.result as QueuedAttendance[]).sort((a, b) => a.queuedAt - b.queuedAt))
    req.onerror = () => resolve(null)
  })
}

export async function queueAttendance(item: Omit<QueuedAttendance, 'id' | 'queuedAt'>): Promise<QueuedAttendance> {
  const entry: QueuedAttendance = {
    ...item,
    id: `${item.groupId}:${item.sessionDate}`,
    queuedAt: Date.now(),
  }
  const db = await openDb()
  if (db) {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put(entry) // same group+date replaces, never duplicates
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    })
  } else {
    memory = [...memory.filter((m) => m.id !== entry.id), entry]
  }
  return entry
}

export async function pendingAttendance(): Promise<QueuedAttendance[]> {
  return (await idbAll()) ?? [...memory]
}

async function removeQueued(id: string): Promise<void> {
  const db = await openDb()
  if (db) {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).delete(id)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    })
  }
  memory = memory.filter((m) => m.id !== id)
}

/** Replay queued attendance in order. Stops at the first failure
 * (still offline / server error) leaving the rest queued. */
export async function replayAttendanceQueue(
  send: (item: QueuedAttendance) => Promise<void>,
): Promise<{ sent: number; remaining: number }> {
  const items = await pendingAttendance()
  let sent = 0
  for (const item of items) {
    try {
      await send(item)
    } catch {
      break
    }
    await removeQueued(item.id)
    sent += 1
  }
  return { sent, remaining: items.length - sent }
}

/** Test helper: wipe the in-memory fallback. */
export function _resetOfflineQueueForTests(): void {
  memory = []
}
