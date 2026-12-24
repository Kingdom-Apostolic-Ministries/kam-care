'use client'
import { useTransition } from 'react'
import { cx } from '@/components/ui'
import { addToGroup } from '../../actions'
import { PersonPicker } from '../../composer'

export function AddMember({ groupId, memberIds }: { groupId: string; memberIds: string[] }) {
  const [pending, start] = useTransition()
  return (
    <div className={cx('px-5 pb-4', pending && 'opacity-60')}>
      <PersonPicker addedIds={memberIds} onPick={(p) => start(() => addToGroup(groupId, [p.id]))} />
    </div>
  )
}
