import { expect, test } from '@playwright/test';

/* The map no longer links to these screens (the Citizens page took the Graph button's place);
   they are still there by address. */
test('moves between the District and City layers and back to the map', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/district.html');

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Old Town: district layer');
  await expect(page.getByRole('region', { name: 'District graph' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Pushes by group' })).toBeVisible();

  await page.getByRole('tab', { name: 'Docklands' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Docklands: district layer');
  await expect(page.getByRole('tab', { name: 'Docklands' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('fast lane')).toBeVisible();

  await page.getByRole('link', { name: 'Next layer: the city' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Port Ashford: city layer');
  await page.getByRole('tab', { name: 'Harbor' }).click();
  await expect(page.getByRole('region', { name: 'From Harbor' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Approval 54 percent' })).toBeVisible();

  await page.getByRole('link', { name: 'Back to the map' }).click();
  await expect(page.locator('.city-name')).toHaveText('Port Ashford');
  expect(errors).toEqual([]);
});
