'use client'
import { useEffect } from 'react'
import { LoadError } from '@/components/load-error'

export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => console.error(error), [error])
  return <LoadError retry={retry} home="/home" crisis />
}
