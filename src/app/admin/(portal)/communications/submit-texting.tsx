'use client'
import { useFormStatus } from 'react-dom'
import { buttonClass } from '@/components/ui'

export function SubmitTexting({ on }: { on: boolean }) {
  const { pending } = useFormStatus()
  return <button disabled={pending} className={buttonClass('secondary', 'sm')}>{pending ? 'Saving…' : on ? 'Turn texting off' : 'Turn texting on'}</button>
}
