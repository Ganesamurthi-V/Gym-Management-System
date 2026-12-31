import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// Only for the tsconfig '@/' alias, which vitest does not read on its own.
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('.', import.meta.url)) } },
})
