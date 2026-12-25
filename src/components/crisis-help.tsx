import { LifeBuoy } from 'lucide-react'
import { cx } from './ui'

const link = 'flex min-h-12 items-center justify-center rounded-xl px-3 text-center text-[17px] font-semibold'

/** Crisis numbers as tap-to-call buttons. For moments when someone may need help right now. */
export function CrisisCard({ title = 'If you need help right now', children, className }: { title?: string; children?: React.ReactNode; className?: string }) {
  return (
    <section className={cx('rounded-2xl border-2 border-urgent/30 bg-white p-5 text-ink', className)} aria-label="Help right now">
      <h2 className="flex items-center gap-2 text-lg font-semibold"><LifeBuoy className="size-5 shrink-0 text-urgent" aria-hidden /> {title}</h2>
      <p className="mt-1 text-[16px] text-ink-muted">{children ?? 'KAM Care is not watched around the clock. These lines are, day and night.'}</p>
      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <a href="tel:988" className={cx(link, 'bg-navy-800 text-white hover:bg-navy-700')}>Call 988</a>
        <a href="sms:988" className={cx(link, 'border border-navy-800 text-navy-800 hover:bg-navy-50')}>Text 988</a>
        <a href="tel:911" className={cx(link, 'col-span-2 bg-urgent text-white hover:opacity-90')}>In danger now? Call 911</a>
      </div>
      <p className="mt-3 text-sm text-ink-muted">988 is the free Suicide &amp; Crisis Lifeline, for any emotional crisis.</p>
    </section>
  )
}

/** One quiet line that sits at the end of every member page. */
export function CrisisLine({ className }: { className?: string }) {
  return (
    <p className={cx('text-center text-[15px] text-ink-muted', className)}>
      In a crisis? <a href="tel:988" className="inline-block py-2 font-semibold text-navy-800 underline underline-offset-2">Call 988</a>
      {' '}or, in danger, <a href="tel:911" className="inline-block py-2 font-semibold text-navy-800 underline underline-offset-2">911</a>
    </p>
  )
}
