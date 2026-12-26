import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url))

export default defineConfig({
  resolve: { alias: { '@': at('./src'), 'server-only': at('./tests/server-only.ts') } },
  test: {
    include: ['tests/**/*.test.ts'],
    setupFiles: ['./tests/setup.ts'],
    // The care engine tests share one local database.
    fileParallelism: false,
    testTimeout: 20_000,
  },
})
