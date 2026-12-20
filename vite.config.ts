import { defineConfig } from 'vitest/config';

export default defineConfig({
  server: {
    // Listen on every interface so the dev container can forward the port to the host browser.
    host: true,
    port: 5173,
    strictPort: true,
  },
  build: {
    rolldownOptions: {
      // The game, the District and City layer screens, and the large-world benchmark.
      input: { main: 'index.html', district: 'district.html', city: 'city.html', benchmark: 'benchmark.html' },
      output: {
        // Three.js gets its own file: it rarely changes, so browsers keep it cached across game updates.
        codeSplitting: { groups: [{ name: 'three', test: /node_modules[\\/]three[\\/]/ }] },
      },
    },
    // Three.js is one ~550 kB library on its own; warn only if a chunk grows beyond that.
    chunkSizeWarningLimit: 650,
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
