import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { alias: { '@': resolve(import.meta.dirname, 'src') } },
  define: { __APP_VERSION__: JSON.stringify('test') },
  test: { include: ['tests/**/*.test.ts'] },
})
