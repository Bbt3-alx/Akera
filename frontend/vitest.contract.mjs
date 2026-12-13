import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['integration/*.contract.mjs'],
    hookTimeout: 180_000,
    testTimeout: 30_000,
    fileParallelism: false,
    pool: 'threads',
    server: { deps: { external: [/[/\\]backend[/\\]/] } },
  },
})
