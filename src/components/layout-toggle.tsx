'use client'
import { useEffect, useSyncExternalStore } from 'react'
import { Monitor, Smartphone } from 'lucide-react'
import clsx from 'clsx'

/**
 * Lets anyone switch any page between the desktop and mobile layout. The choice is kept on this
 * device; with no choice, pages follow the screen size. It sets data-layout on <html>, which the
 * sm/md/lg/xl breakpoints in globals.css obey, so pages need nothing special.
 */
type Layout = 'desktop' | 'mobile'
const KEY = 'kam-layout'
const listeners = new Set<() => void>()

/** Runs before first paint (see layout.tsx), so a saved choice never flashes the other layout. */
export function LayoutScript() {
  const js = `try{var l=localStorage.getItem('${KEY}');if(l==='desktop'||l==='mobile'){document.documentElement.dataset.layout=l;if(l==='desktop')document.querySelectorAll('meta[name=viewport]').forEach(function(m){m.content='width=1280, viewport-fit=cover'})}}catch(e){}`
  return <script type={typeof window === 'undefined' ? 'text/javascript' : 'text/plain'} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: js }} />
}

// Phones only show a real desktop page when the viewport itself is desktop width.
function syncViewport() {
  const content = document.documentElement.dataset.layout === 'desktop' ? 'width=1280, viewport-fit=cover' : 'width=device-width, initial-scale=1, viewport-fit=cover'
  document.querySelectorAll<HTMLMetaElement>('meta[name=viewport]').forEach((m) => { if (m.content !== content) m.content = content })
}

function choose(layout: Layout) {
  document.documentElement.dataset.layout = layout
  try { localStorage.setItem(KEY, layout) } catch { /* private browsing: applies until the page is closed */ }
  syncViewport()
  listeners.forEach((l) => l())
}

function subscribe(onChange: () => void) {
  const wide = matchMedia('(min-width: 64rem)')
  listeners.add(onChange)
  wide.addEventListener('change', onChange)
  return () => { listeners.delete(onChange); wide.removeEventListener('change', onChange) }
}
const current = (): Layout => (document.documentElement.dataset.layout as Layout | undefined) ?? (matchMedia('(min-width: 64rem)').matches ? 'desktop' : 'mobile')

const OPTIONS = [
  { value: 'desktop', label: 'Desktop', Icon: Monitor },
  { value: 'mobile', label: 'Mobile', Icon: Smartphone },
] as const

export function LayoutToggle() {
  const layout = useSyncExternalStore(subscribe, current, () => null)

  useEffect(() => {
    syncViewport()
    // Next.js can add its own viewport tag again while hydrating or navigating.
    const seen = new MutationObserver(syncViewport)
    seen.observe(document.head, { childList: true })
    return () => seen.disconnect()
  }, [])

  return (
    <div role="group" aria-label="Page layout" className="layout-toggle flex items-center justify-center gap-1 px-3 py-3 text-sm text-ink-muted print:hidden">
      <span className="mr-1">Layout</span>
      {OPTIONS.map(({ value, label, Icon }) => (
        <button
          key={value}
          type="button"
          onClick={() => choose(value)}
          aria-pressed={layout === value}
          className={clsx('flex min-h-11 items-center gap-1.5 rounded-lg px-3 lg:min-h-8', layout === value ? 'bg-track font-semibold text-ink' : 'hover:bg-track hover:text-ink')}
        >
          <Icon className="size-3.5" aria-hidden /> {label}
        </button>
      ))}
    </div>
  )
}
