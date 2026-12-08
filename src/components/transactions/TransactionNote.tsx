'use client'

import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { useTransactionNote } from './note-store'

interface Props {
  transactionId: string
  serverNote: string | null
}

/** Renders children only while the row has no note (e.g. the hover "add note" button). */
export function WhenNoNote({
  transactionId,
  serverNote,
  children,
}: Props & { children: ReactNode }) {
  const note = useTransactionNote(transactionId, serverNote)
  return note ? null : <>{children}</>
}

/** The note text (plus optional trailing controls), or nothing when the row has no note. */
export function TransactionNoteText({
  transactionId,
  serverNote,
  className,
  textClassName,
  children,
}: Props & { className?: string; textClassName?: string; children?: ReactNode }) {
  const note = useTransactionNote(transactionId, serverNote)
  if (!note) return null
  return (
    <div className={className}>
      <p
        className={cn(
          'font-display italic text-label leading-snug text-muted-foreground',
          textClassName
        )}
      >
        {note}
      </p>
      {children}
    </div>
  )
}
