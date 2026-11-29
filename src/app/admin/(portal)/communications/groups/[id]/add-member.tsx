'use client'
import { useTransition } from 'react'
import { addToGroup } from '../../actions'
import { PersonPicker } from '../../composer'

export function AddMember({ groupId }: { groupId: string }) {
  const [pending, start] = useTransition()
  return (
    <div className={pending ? 'opacity-60' : undefined}>
      <PersonPicker placeholder="Add someone by name or email" onPick={(p) => start(() => addToGroup(groupId, [p.id]))} />
    </div>
  )
}
