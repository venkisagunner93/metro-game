import { defineConfig } from 'vitest/config';

/** The project folder (ending in /); paths below are spelled out from here. */
const projectFolder = decodeURIComponent(new URL('.', import.meta.url).pathname);
/** Set by the end-to-end tests: they run as root in the Playwright image and keep their own Vite cache,
    so the dev server (running as the node user) never finds its cache owned by someone else. */
declare const process: { env: Record<string, string | undefined> };

/** The five pages (index, citizens, district, city, benchmark) sit in src/pages, next to their scripts. */
const pagesFolder = `${projectFolder}src/pages/`;

export default defineConfig({
  // Pages are served from the site root: src/pages/district.html is /district.html.
  root: pagesFolder,
  cacheDir: `${projectFolder}node_modules/${process.env.VITE_CACHE_NAME ?? '.vite'}`,
  server: {
    // Listen on every interface so the dev container can forward the port to the host browser.
    host: true,
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: `${projectFolder}dist`,
    emptyOutDir: true,
    rolldownOptions: {
      // The game, the Citizens page, the District and City layer screens, and the large-world benchmark.
      input: {
        main: `${pagesFolder}index.html`,
        citizens: `${pagesFolder}citizens.html`,
        district: `${pagesFolder}district.html`,
        city: `${pagesFolder}city.html`,
        benchmark: `${pagesFolder}benchmark.html`,
      },
      output: {
        // Three.js gets its own file: it rarely changes, so browsers keep it cached across game updates.
        codeSplitting: { groups: [{ name: 'three', test: /node_modules[\\/]three[\\/]/ }] },
      },
    },
    // Three.js is one ~550 kB library on its own; warn only if a chunk grows beyond that.
    chunkSizeWarningLimit: 650,
  },
  test: {
    root: projectFolder,
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
  },
});
