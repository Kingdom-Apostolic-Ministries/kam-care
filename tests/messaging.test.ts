import { afterEach, expect, test, vi } from 'vitest'

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules() })

test('an email held back by the rate limit is tried again', async () => {
  vi.stubEnv('RESEND_API_KEY', 'test-key')
  vi.resetModules()
  const replies = [new Response('', { status: 429, headers: { 'retry-after': '0' } }), new Response('{}', { status: 200 })]
  const send = vi.fn(async () => replies.shift()!)
  vi.stubGlobal('fetch', send)
  const { sendEmail } = await import('@/lib/messaging')
  expect(await sendEmail('someone@example.test', 'Hi', 'Hello')).toBe('sent')
  expect(send).toHaveBeenCalledTimes(2)
})
