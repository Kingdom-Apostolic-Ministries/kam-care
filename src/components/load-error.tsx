import { CrisisCard } from './crisis-help'
import { buttonClass } from './ui'

/** Shown when a page or a save fails. Says plainly that it may not have gone through. */
export function LoadError({ retry, home, crisis }: { retry: () => void; home: string; crisis?: boolean }) {
  return (
    <div className="mx-auto max-w-md space-y-5 px-5 py-10" role="alert">
      <h1 className="font-serif text-[1.7rem] leading-tight font-semibold">That didn&apos;t work</h1>
      <p className="text-[17px] text-ink-muted">Something went wrong on our side. If you were sending or saving something, it may not have gone through, so please check before trying again.</p>
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={retry} className={buttonClass('primary', 'lg')}>Try again</button>
        {/* A full page load, so a broken page state isn't carried along. */}
        <button type="button" onClick={() => location.assign(home)} className={buttonClass('secondary', 'lg')}>Go to the start page</button>
      </div>
      {crisis && <CrisisCard />}
    </div>
  )
}
