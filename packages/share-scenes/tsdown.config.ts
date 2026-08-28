import { defineConfig } from 'tsdown'

export default defineConfig({
  banner: {
    dts: `/**
 * Type-safe shared-link scenes for browser URL flows, with injectable URL sources for SSR and tests.
 *
 * Offline documentation matching this installed version starts at \`docs/README.md\`, relative to
 * the package root.
 *
 * @packageDocumentation
 */`,
  },
  clean: true,
  dts: true,
  entry: ['src/index.ts'],
  format: ['esm'],
  outExtensions: () => ({ dts: '.d.ts', js: '.js' }),
  sourcemap: true,
  target: 'es2019',
})
