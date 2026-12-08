'use client'

import { useEffect, useSyncExternalStore } from 'react'

// Notes saved in this tab, shown before the revalidated server rows arrive.
// Keyed by transaction id; each entry is a stable object so snapshots compare by identity.
const overrides = new Map<string, { note: string | null }>()
const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function setNoteOverride(transactionId: string, note: string | null) {
  overrides.set(transactionId, { note })
  emit()
}

export function clearNoteOverride(transactionId: string) {
  if (overrides.delete(transactionId)) emit()
}

/** The note to show for a row: the just-saved value if there is one, else the server value. */
export function useTransactionNote(transactionId: string, serverNote: string | null) {
  const override = useSyncExternalStore(
    subscribe,
    () => overrides.get(transactionId),
    () => undefined
  )

  // Once the server rows catch up, drop the override so later server changes show through.
  useEffect(() => {
    if (override && override.note === serverNote) clearNoteOverride(transactionId)
  }, [override, serverNote, transactionId])

  return override ? override.note : serverNote
}
