'use client'
import { useFormStatus } from 'react-dom'
import { submitClass } from './parts'

/** Turns itself off while sending, so a second tap can't send the request twice. */
export function SubmitButton({ children, pendingText = 'Sending…', disabled }: { children: React.ReactNode; pendingText?: string; disabled?: boolean }) {
  const { pending } = useFormStatus()
  return <button disabled={disabled || pending} className={submitClass}>{pending ? pendingText : children}</button>
}
