'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button, cx, inputClass } from '@/components/ui'
import { createGroup } from './actions'

export function NewGroup() {
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const router = useRouter()
  return (
    <form
      className="flex flex-wrap gap-2 px-5 pb-5"
      onSubmit={(e) => {
        e.preventDefault()
        start(async () => {
          const res = await createGroup(name)
          if (res.error) return setError(res.error)
          router.push(`/admin/communications/groups/${res.id}`)
        })
      }}
    >
      <input value={name} onChange={(e) => { setName(e.target.value); setError(null) }} className={cx(inputClass, 'max-w-xs')} placeholder="New group name" aria-label="New group name" maxLength={80} />
      <Button type="submit" variant="secondary" disabled={pending || name.trim().length < 2}>Create group</Button>
      {error && <p className="w-full text-sm text-urgent" role="alert">{error}</p>}
    </form>
  )
}
