import { expect, test } from '@playwright/test';

// Lets the page collect garbage before measuring memory.
test.use({ launchOptions: { args: ['--js-flags=--expose-gc', '--enable-precise-memory-info'] } });

/* Runs the large-world benchmark briefly. Test machines draw with a software renderer, so frame rate
   and stalls are reported, not enforced; the world's size, draw calls and memory are enforced. */
test('flies over 200,000 buildings within the draw-call and memory budgets', async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/benchmark.html?seconds=8');
  await page.waitForFunction(() => window.benchmarkResult !== undefined, undefined, { timeout: 220_000, polling: 1000 });
  const result = await page.evaluate(() => window.benchmarkResult);
  if (!result) throw new Error('the benchmark finished without a result');
  await testInfo.attach('benchmark-result.json', { body: JSON.stringify(result, null, 2), contentType: 'application/json' });
  console.log(await page.locator('#benchmark-report').textContent());

  expect(result.world.lots).toBeGreaterThan(190_000);
  expect(result.world.freeways).toBeGreaterThan(0);
  expect(result.frames.frames).toBeGreaterThan(0);
  expect(result.frames.maxDrawCalls).toBeLessThan(300);
  expect(result.memory.jsHeapMegabytes + result.memory.geometryMegabytes).toBeLessThan(500);
  expect(errors).toEqual([]);
});
