import Link from 'next/link'
import type { ReactNode } from 'react'

export function BackHeader({ title, sub }: { title: string; sub?: ReactNode }) {
  return (
    <header className="mb-6">
      <Link href="/home" className="-ml-2 inline-block rounded-lg px-2 py-2 text-lg font-medium text-navy-800">← Home</Link>
      <h1 className="mt-3 font-serif text-3xl leading-tight font-semibold">{title}</h1>
      {sub && <p className="mt-2 text-lg text-ink-muted">{sub}</p>}
    </header>
  )
}

export function StickySubmit({ children }: { children: ReactNode }) {
  return (
    <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] -mx-5 mt-8 border-t border-line bg-canvas px-5 py-4 lg:static lg:mx-0 lg:border-t-0 lg:px-0">
      {children}
    </div>
  )
}

export const submitClass = 'w-full rounded-lg bg-navy-800 py-4 text-lg font-semibold text-white hover:bg-navy-700 disabled:opacity-60'
export const textareaClass = 'w-full rounded-lg border border-field bg-white p-4 text-lg text-ink focus:border-navy-700'
export const chipClass =
  'group relative cursor-pointer rounded-full border border-field bg-white px-6 py-2.5 text-lg font-semibold has-[:checked]:border-navy-800 has-[:checked]:bg-navy-800 has-[:checked]:text-white has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-navy-700'
export const optionCardClass =
  'group relative block cursor-pointer rounded-xl border border-field bg-white p-4 has-[:checked]:border-navy-800 has-[:checked]:bg-navy-100 has-[:checked]:ring-1 has-[:checked]:ring-navy-800 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-navy-700'

export async function ErrorNote({ searchParams, messages }: { searchParams: Promise<{ error?: string }>; messages: Record<string, string> }) {
  const { error } = await searchParams
  if (!error) return null
  return <p className="mb-4 rounded-lg bg-urgent-bg px-3 py-2 text-base text-urgent" role="alert">{messages[error] ?? 'Something went wrong. Please try again.'}</p>
}
