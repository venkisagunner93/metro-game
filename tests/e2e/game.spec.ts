import { expect, test, type Locator, type Page } from '@playwright/test';
import type {} from '../../src/citizens-screen/test-handle';
import { CITY_ORIGIN } from '../../src/config';

/* Blocks used below, in region coordinates. The starting city covers the 26 columns and rows from
   CITY_ORIGIN; east of it is open grass, close to the starting camera. */
const OPEN_ROAD_START = { column: CITY_ORIGIN + 30, row: CITY_ORIGIN + 18 };
const OPEN_ROAD_END = { column: CITY_ORIGIN + 34, row: CITY_ORIGIN + 18 };
const OPEN_ZONE_BLOCK = { column: CITY_ORIGIN + 32, row: CITY_ORIGIN + 21 };

/** Port Ashford, ready built: most tests here need its roads and buildings. */
const PORT_ASHFORD = '/?start=port-ashford';

/** Load the game and fail the test on any script error. */
async function openGame(page: Page, address = PORT_ASHFORD): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto(address);
  await expect(page.locator('#loading-message')).toBeHidden();
  await page.waitForFunction(() => window.metroTest !== undefined);
  return errors;
}

async function screenPositionOf(page: Page, block: { column: number; row: number }): Promise<{ x: number; y: number }> {
  const position = await page.evaluate(({ column, row }) => window.metroTest?.screenPositionOf(column, row), block);
  if (!position) throw new Error('test handle missing');
  const viewport = page.viewportSize();
  if (!viewport || position.x < 90 || position.y < 0 || position.x > viewport.width || position.y > viewport.height - 70) {
    throw new Error(`Block ${String(block.column)}, ${String(block.row)} is off screen at ${JSON.stringify(position)}`);
  }
  return position;
}

async function blockAt(page: Page, block: { column: number; row: number }) {
  return page.evaluate(({ column, row }) => window.metroTest?.block(column, row), block);
}

async function balance(page: Page): Promise<number> {
  return page.evaluate(() => window.metroTest?.balance() ?? Number.NaN);
}

/** Open a tool's menu by hovering its rail button, then pick an option. */
/** Zones keep to roads: lay a short road beside the block the tests zone. */
async function layRoadBesideZoneBlock(page: Page): Promise<void> {
  const row = OPEN_ZONE_BLOCK.row + 1;
  await page.evaluate(([from, to]) => window.metroTest?.drawRoad(from, to, 'small'), [[OPEN_ZONE_BLOCK.column - 2, row], [OPEN_ZONE_BLOCK.column + 2, row]] as const);
}

async function chooseToolOption(page: Page, toolName: string, optionLabel: string): Promise<void> {
  await page.getByRole('button', { name: toolName, exact: true }).hover();
  await page.getByRole('menuitemradio', { name: new RegExp(optionLabel) }).click();
}

/** The number in the "now" column of the Citizens page's table. */
function numberNow(page: Page, label: string): Locator {
  return page.getByRole('group', { name: label, exact: true }).locator('.number-now');
}

/** Find a citizen by name on the Citizens page, and open the first one found. */
async function searchFor(page: Page, name: string): Promise<void> {
  await page.getByRole('searchbox', { name: 'Search by name' }).fill(name);
  await page.getByRole('group', { name: 'Citizens found' }).getByRole('button').first().click();
}

/** Wait until the dots and the view have stopped moving. */
async function graphAtRest(page: Page): Promise<void> {
  await expect(page.getByRole('application')).toHaveAttribute('aria-busy', 'false', { timeout: 30_000 });
}

test('loads Port Ashford without errors and shows live city numbers', async ({ page }) => {
  const errors = await openGame(page);
  await expect(page.locator('.city-name')).toHaveText('Port Ashford');
  await expect(page.locator('#population-value')).not.toHaveText('—');
  await expect(page.locator('#game-date')).toContainText('Mar 1, Year 1');
  await expect(page.getByText('Time is paused')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a new city is empty land with 200 citizens, who live month by month on the Citizens page', async ({ page }) => {
  const errors = await openGame(page, '/');
  // Nothing is built.
  expect(await page.evaluate(() => window.metroTest?.firstBuildingBlock() ?? null)).toBeNull();
  expect(await blockAt(page, { column: CITY_ORIGIN + 13, row: CITY_ORIGIN + 13 })).toMatchObject({ kind: 'grass' });
  await expect(page.locator('#population-value')).toHaveText('200');

  // Time runs without errors on empty land.
  await page.getByRole('button', { name: 'Fastest' }).click();
  await page.waitForFunction(() => (window.metroTest?.day() ?? 0) > 90);

  // The Citizens page: everyone in the graph, and nobody open.
  await page.getByRole('link', { name: 'Citizens' }).click();
  await page.waitForURL(/citizens/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Citizens');
  await expect(numberNow(page, 'Citizens')).toHaveText('200');
  await expect(numberNow(page, 'Alone')).toHaveText('200');
  await expect(page.getByRole('group', { name: 'Citizens', exact: true })).toHaveText('Citizens200');
  await expect(page.getByRole('region', { name: 'Last month' })).toContainText('No month has passed since you opened the page.');
  await expect(page.getByRole('article')).toBeHidden();
  await searchFor(page, 'Maya');
  const maya = page.getByRole('article', { name: 'Maya' });
  await expect(maya).toContainText('14 years');
  await expect(maya).toContainText('Looking for work');
  const factOf = (citizen: Locator, label: string) => citizen.locator('.line', { has: page.getByText(label, { exact: true }) }).locator('dd');
  // What matters is in view; the rest opens when asked for.
  await expect(maya).toContainText('80 of 100');
  await expect(maya.getByRole('button', { name: 'Wealth' })).toContainText('$0');
  await expect(maya.getByRole('img', { name: 'Drive: content 10%, measured 20%, risk taker 70%' })).toBeVisible();
  await expect(factOf(maya, 'Address')).toBeHidden();
  await maya.getByRole('button', { name: 'About' }).click();
  await expect(factOf(maya, 'Address')).toHaveText('Home 1');
  await expect(factOf(maya, 'Sex')).toHaveText('Female');
  await expect(factOf(maya, 'Desire to study')).toHaveText('−27.5');
  await expect(factOf(maya, 'Desire to work')).toHaveText('+42.5');
  await expect(maya.getByRole('region', { name: 'Listens to' })).toHaveText('Listens toPartner15%Family12%Friends54%City19%');
  // Everything fits on the screen, all of a citizen's details too: nothing scrolls.
  const fits = () => page.evaluate(() => [document.documentElement, ...document.querySelectorAll('.citizen')].every((box) => box.scrollHeight <= box.clientHeight + 1));
  expect(await fits()).toBe(true);
  await page.setViewportSize({ width: 1280, height: 720 });
  expect(await fits()).toBe(true);
  await maya.getByRole('button', { name: 'Wealth' }).click();
  await expect(maya).toContainText('No month has passed yet.');
  await maya.getByRole('button', { name: 'Back' }).click();
  expect(await fits()).toBe(true);
  await page.setViewportSize({ width: 1440, height: 940 });

  // A month, then the rest of a year.
  const date = page.locator('.citizens-date');
  await expect(date).toHaveText('Mar 1, Year 1');
  await page.getByRole('button', { name: '+1 month' }).click();
  await expect(date).toHaveText('Apr 1, Year 1');
  await expect(maya).toContainText('Working');
  await maya.getByRole('button', { name: 'Wealth' }).click();
  await expect(maya.getByRole('button', { name: 'Wealth' })).toContainText('$42');
  await expect(factOf(maya, 'Extras')).toHaveText('−$258');
  await maya.getByRole('button', { name: 'About' }).click();
  await expect(factOf(maya, 'Profession')).toHaveText('General work');
  for (let month = 2; month <= 12; month++) await page.getByRole('button', { name: '+1 month' }).click();
  await expect(date).toHaveText('Mar 1, Year 2');
  await expect(factOf(maya, 'Experience')).toHaveText('General work, 12 months');

  // A year ago is known now.
  await expect(page.getByRole('group', { name: 'Alone', exact: true })).toContainText('200 a year ago');
  await expect(page.getByRole('region', { name: 'Last month' }).first()).toContainText('New friendships');

  // Searching finds only the names with the text in them.
  const search = page.getByRole('searchbox', { name: 'Search by name' });
  await search.fill('oma');
  const found = page.getByRole('group', { name: 'Citizens found' });
  await expect(found.getByRole('button', { name: /Omar/ }).first()).toBeVisible();
  await expect(found.getByRole('button', { name: /Maya/ })).toBeHidden();
  await search.fill('nobody is called this');
  await expect(page.getByText('Nobody by that name.')).toBeVisible();
  await search.fill('');

  // Nine more years, then Omar.
  for (let year = 2; year <= 10; year++) await page.getByRole('button', { name: '+1 year' }).click();
  await expect(date).toHaveText('Mar 1, Year 11');
  expect(await fits()).toBe(true);
  await searchFor(page, 'Omar');
  const omar = page.getByRole('article', { name: 'Omar' });
  await omar.getByRole('button', { name: 'About' }).click();
  await expect(factOf(omar, 'Education')).toHaveText('University');

  // Playing moves time on, and pausing stops it.
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(date).toHaveText('May 1, Year 11');
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('button', { name: 'Pause' })).toHaveAttribute('aria-pressed', 'true');
  const pausedAt = await date.textContent();
  await page.waitForTimeout(1_500);
  await expect(date).toHaveText(pausedAt ?? '');

  // Back on the map and saved there, time and the citizens are as they were left.
  await page.getByRole('link', { name: 'Back to the map' }).click();
  await expect(page.locator('#loading-message')).toBeHidden();
  await page.waitForFunction(() => window.metroTest !== undefined);
  expect(await page.evaluate(() => window.metroTest?.citizens()[0]?.ageMonths)).toBeGreaterThanOrEqual(168 + 122);
  await page.evaluate(() => window.metroTest?.saveNow());
  const couple = await page.evaluate(() => {
    const citizens = window.metroTest?.citizens() ?? [];
    const one = citizens.find((citizen) => citizen.partner !== null);
    const other = citizens.find((citizen) => citizen.id === one?.partner);
    return one && other ? { id: one.id, partnerName: `${other.firstName} ${other.lastName}` } : null;
  });
  if (!couple) throw new Error('expected a couple after ten years');
  await page.getByRole('link', { name: 'Citizens' }).click();
  await page.waitForURL(/citizens/);
  await expect(date).toHaveText(pausedAt ?? '');

  // A click on a partner's name opens that person.
  await graphAtRest(page);
  const dot = await page.evaluate((id) => window.citizensTest?.dotOf(id) ?? null, couple.id);
  if (!dot) throw new Error('expected a dot for everyone');
  await page.mouse.click(dot.x, dot.y);
  await page.getByRole('region', { name: 'Family' }).getByRole('button', { name: `${couple.partnerName} partner` }).click();
  await expect(page.locator('.citizen-name')).toHaveText(couple.partnerName);
  await page.getByRole('region', { name: 'Family' }).getByRole('button', { name: /See all/ }).click();
  await expect(page.getByRole('group', { name: 'Partner' }).getByRole('button')).toContainText('100%');
  await expect(page.getByRole('article', { name: couple.partnerName })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 720 });
  expect(await fits()).toBe(true);
  await page.setViewportSize({ width: 1440, height: 940 });

  // A new city starts again.
  await page.getByRole('link', { name: 'Back to the map' }).click();
  await page.waitForFunction(() => window.metroTest !== undefined);
  await page.getByRole('button', { name: 'New city' }).click();
  expect(await page.evaluate(() => window.metroTest?.citizens()[0]?.health)).toBe(80);
  expect(errors).toEqual([]);
});

test('the graph opens a citizen from their dot, goes to a relative, and closes again', async ({ page }) => {
  const errors = await openGame(page, '/');
  await page.evaluate(() => window.metroTest?.saveNow());
  await page.getByRole('link', { name: 'Citizens' }).click();
  await page.waitForURL(/citizens/);
  const date = page.locator('.citizens-date');
  // Children take a few years to come.
  for (let year = 1; year <= 5; year++) await page.getByRole('button', { name: '+1 year' }).click();
  await expect(date).toHaveText('Mar 1, Year 6');
  await graphAtRest(page);
  const family = await page.evaluate(() => {
    const citizens = window.citizensTest?.citizens() ?? [];
    const parent = citizens.find(({ children }) => children.length > 0);
    const child = citizens.find(({ id }) => id === parent?.children[0]);
    const dot = parent && window.citizensTest?.dotOf(parent.id);
    return parent && child && dot ? { parent: `${parent.firstName} ${parent.lastName}`, child: `${child.firstName} ${child.lastName}`, childId: child.id, dot } : null;
  });
  if (!family) throw new Error('expected a parent after five years');

  // Pointing at a dot shows the name and age, and nothing else.
  await page.mouse.move(family.dot.x, family.dot.y);
  await expect(page.locator('.graph-tooltip')).toHaveText(new RegExp(`^${family.parent} \\d+ years?(, \\d+ months?)?$`));
  await page.mouse.click(family.dot.x, family.dot.y);
  await expect(page.getByRole('article', { name: family.parent })).toBeVisible();

  // Their child's name leads there: the panel changes, and the graph brings the dot to its middle.
  await page.getByRole('region', { name: 'Family' }).getByRole('button', { name: `${family.child} child` }).first().click();
  await expect(page.locator('.citizen-name')).toHaveText(family.child);
  await graphAtRest(page);
  const place = await page.evaluate((id) => window.citizensTest?.dotOf(id) ?? null, family.childId);
  const graph = await page.getByRole('application').boundingBox();
  const panel = await page.getByRole('article').boundingBox();
  if (!place || !graph || !panel) throw new Error('expected the graph and the panel');
  expect(Math.abs(place.x - (graph.x + panel.x) / 2)).toBeLessThan(3);

  // The details stay open and up to date while time goes on.
  const age = await page.locator('.citizen-age').textContent();
  await page.getByRole('button', { name: '+1 month' }).click();
  await expect(page.locator('.citizen-age')).not.toHaveText(age ?? '');

  // Escape, the button and an empty part of the graph all close it.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('article')).toBeHidden();
  await searchFor(page, family.child);
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('article')).toBeHidden();
  await searchFor(page, family.child);
  await page.getByRole('button', { name: 'Fit everything' }).click();
  await graphAtRest(page);
  await page.mouse.click(graph.x + 6, graph.y + 30);
  await expect(page.getByRole('article')).toBeHidden();

  // The panel of someone who dies stays open, and says so.
  await graphAtRest(page);
  const oldest = await page.evaluate(() => window.citizensTest?.citizens().sort((one, other) => other.ageMonths - one.ageMonths)[0]?.id ?? '');
  const oldestDot = await page.evaluate((id) => window.citizensTest?.dotOf(id) ?? null, oldest);
  if (!oldestDot) throw new Error('expected a dot for everyone');
  await page.mouse.click(oldestDot.x, oldestDot.y);
  await expect(page.getByRole('article')).toBeVisible();
  const died = page.locator('.citizen-died');
  for (let year = 0; year < 100 && !await died.isVisible(); year += 5) {
    const before = await date.textContent();
    for (let press = 0; press < 5; press++) await page.getByRole('button', { name: '+1 year' }).click();
    await expect(date).toHaveText(`Mar 1, Year ${String(Number(before?.split(' ').at(-1)) + 5)}`.replace('Mar', before?.slice(0, 3) ?? ''));
  }
  await expect(died).toContainText('has died. These are the last details.');
  expect(errors).toEqual([]);
});

test('stays within the draw-call budget on a 2,560-block map', async ({ page }) => {
  const errors = await openGame(page);
  // Pulled right back, the widest set of chunks is on screen.
  await page.evaluate(() => { window.metroTest?.setCameraView([0, 0, 0], [150, 200, 150]); });
  await expect.poll(async () => (await page.evaluate(() => window.metroTest?.renderStats()))?.pendingBuilds, { timeout: 20_000 }).toBe(0);
  for (const view of [[[0, 0, 0], [22, 26, 24]], [[0, 0, 0], [150, 200, 150]]] as const) {
    await page.evaluate(([target, position]) => { window.metroTest?.setCameraView(target, position); }, view);
    await expect.poll(async () => (await page.evaluate(() => window.metroTest?.renderStats()))?.pendingBuilds, { timeout: 20_000 }).toBe(0);
    await page.waitForTimeout(300);
    const stats = await page.evaluate(() => window.metroTest?.renderStats());
    expect(stats?.drawCalls).toBeGreaterThan(0);
    expect(stats?.drawCalls).toBeLessThan(300);
  }
  expect(errors).toEqual([]);
});

test('keeps the city between visits, and forgets it for a new city', async ({ page }) => {
  const errors = await openGame(page);
  await layRoadBesideZoneBlock(page);
  await chooseToolOption(page, 'Zones', 'Industry');
  const zoneAt = await screenPositionOf(page, OPEN_ZONE_BLOCK);
  await page.mouse.click(zoneAt.x, zoneAt.y);
  expect(await blockAt(page, OPEN_ZONE_BLOCK)).toMatchObject({ kind: 'I' });
  const balance = await page.evaluate(() => window.metroTest?.balance());
  await page.evaluate(() => window.metroTest?.saveNow());

  await page.reload();
  await expect(page.locator('#loading-message')).toBeHidden();
  await page.waitForFunction(() => window.metroTest !== undefined);
  expect(await blockAt(page, OPEN_ZONE_BLOCK)).toMatchObject({ kind: 'I' });
  expect(await page.evaluate(() => window.metroTest?.balance())).toBe(balance);
  await expect(page.locator('#population-value')).toHaveText('200');

  await page.getByRole('button', { name: 'New city' }).click();
  await page.evaluate(() => window.metroTest?.saveNow());
  await page.reload();
  await page.waitForFunction(() => window.metroTest !== undefined);
  expect(await blockAt(page, OPEN_ZONE_BLOCK)).toMatchObject({ kind: 'grass' });
  expect(errors).toEqual([]);
});

test('keeps the city when going to the Citizens page and back', async ({ page }) => {
  const errors = await openGame(page);
  await layRoadBesideZoneBlock(page);
  await chooseToolOption(page, 'Zones', 'Industry');
  const zoneAt = await screenPositionOf(page, OPEN_ZONE_BLOCK);
  await page.mouse.click(zoneAt.x, zoneAt.y);
  await page.getByRole('button', { name: 'Fastest' }).click();
  await page.waitForFunction(() => (window.metroTest?.day() ?? 0) > 75);
  const day = await page.evaluate(() => window.metroTest?.day() ?? 0);

  // No manual save: following the link saves the city before leaving.
  await page.locator('a[href="citizens.html"]').click();
  await page.waitForURL(/citizens/);
  await page.getByRole('link', { name: 'Back to the map' }).click();
  await expect(page.locator('#loading-message')).toBeHidden();
  await page.waitForFunction(() => window.metroTest !== undefined);
  expect(await blockAt(page, OPEN_ZONE_BLOCK)).toMatchObject({ kind: 'I' });
  expect(await page.evaluate(() => window.metroTest?.day() ?? 0)).toBeGreaterThanOrEqual(day);
  expect(errors).toEqual([]);
});

test('draws an avenue by dragging, and pays for it', async ({ page }) => {
  const errors = await openGame(page);
  await chooseToolOption(page, 'Roads', 'Avenue');
  await expect(page.locator('#tool-chip-title')).toHaveText('Roads: Avenue');

  const before = await balance(page);
  const start = await screenPositionOf(page, OPEN_ROAD_START);
  const end = await screenPositionOf(page, OPEN_ROAD_END);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 8 });
  // While dragging, the chip sums up what would be built: 5 blocks × 2 lanes.
  await expect(page.locator('#tool-chip-hint')).toHaveText('10 blocks, $1.5M');
  await page.mouse.up();

  expect(await blockAt(page, OPEN_ROAD_START)).toMatchObject({ kind: 'road', roadTier: 'medium' });
  expect(await blockAt(page, OPEN_ROAD_END)).toMatchObject({ kind: 'road', roadTier: 'medium' });
  expect(await balance(page)).toBeCloseTo(before - 1.5, 5);
  expect(errors).toEqual([]);
});

test('Escape finishes the road being laid, and again puts the tool down', async ({ page }) => {
  const errors = await openGame(page);
  await chooseToolOption(page, 'Roads', 'Road');
  const start = await screenPositionOf(page, OPEN_ROAD_START);
  const end = await screenPositionOf(page, OPEN_ROAD_END);
  await page.mouse.click(start.x, start.y);
  await page.mouse.move(end.x, end.y, { steps: 4 });
  // Focus elsewhere (on the page, not the map): Escape still works.
  await page.locator('body').focus();
  await page.keyboard.press('Escape');
  await page.mouse.click(end.x, end.y);
  expect(await blockAt(page, OPEN_ROAD_END)).toMatchObject({ kind: 'grass' });
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Select', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

test('zones open land with the default Homes zone', async ({ page }) => {
  const errors = await openGame(page);
  await expect(page.locator('#tool-chip-title')).toHaveText('Zones: Homes');
  await layRoadBesideZoneBlock(page);
  const target = await screenPositionOf(page, OPEN_ZONE_BLOCK);
  await page.mouse.click(target.x, target.y);
  expect(await blockAt(page, OPEN_ZONE_BLOCK)).toMatchObject({ kind: 'R' });
  expect(errors).toEqual([]);
});

test('fills the land beside a road with a zone on Shift-click', async ({ page }) => {
  const errors = await openGame(page);
  await layRoadBesideZoneBlock(page);
  await chooseToolOption(page, 'Zones', 'Homes');
  const target = await screenPositionOf(page, OPEN_ZONE_BLOCK);
  await page.keyboard.down('Shift');
  await page.mouse.click(target.x, target.y);
  await page.keyboard.up('Shift');
  // The block clicked, and others along the road that were never touched.
  expect(await blockAt(page, OPEN_ZONE_BLOCK)).toMatchObject({ kind: 'R' });
  expect(await blockAt(page, { column: OPEN_ZONE_BLOCK.column + 2, row: OPEN_ZONE_BLOCK.row - 1 })).toMatchObject({ kind: 'R' });
  expect(errors).toEqual([]);
});

test('selects a building and renames it', async ({ page }) => {
  const errors = await openGame(page);
  await page.getByRole('button', { name: 'Select', exact: true }).click();
  const building = await page.evaluate(() => window.metroTest?.firstBuildingBlock() ?? null);
  if (!building) throw new Error('the starting city has buildings');
  const target = await screenPositionOf(page, building);
  await page.mouse.click(target.x, target.y);

  const panel = page.getByRole('region', { name: 'Building properties' });
  await expect(panel).toBeVisible();
  const name = panel.getByLabel('Name');
  await expect(name).not.toHaveValue('');
  await name.fill('Test Tower');
  await name.press('Enter');
  // Only the Name field was changed, so only its label says so.
  await expect(panel.locator('label[for="building-name"] .edited-tag')).toBeVisible();
  await expect(panel.locator('label[for="building-use"] .edited-tag')).toBeHidden();
  await expect(panel.getByRole('button', { name: 'Reset to the city’s choice' })).toBeVisible();

  await panel.getByRole('button', { name: 'Close' }).click();
  await expect(panel).toBeHidden();
  expect(errors).toEqual([]);
});

test('runs time at the fastest speed', async ({ page }) => {
  const errors = await openGame(page);
  await page.getByRole('button', { name: 'Fastest' }).click();
  await expect(page.getByText('Time is paused')).toBeHidden();
  await page.waitForFunction(() => (window.metroTest?.day() ?? 0) > 70);
  await expect(page.locator('#game-date')).not.toContainText('Mar 1,');
  expect(errors).toEqual([]);
});

test('sketches a freeway in the planner and asks the city to build it', async ({ page }) => {
  const errors = await openGame(page);
  await chooseToolOption(page, 'Roads', 'Freeway');
  const planner = page.getByRole('region', { name: 'Freeway planner' });
  await expect(planner).toBeVisible();

  const map = planner.getByRole('img', { name: /Region map/ });
  const bounds = await map.boundingBox();
  if (!bounds) throw new Error('planner map not laid out');
  const side = Math.min(bounds.width, bounds.height);
  const left = bounds.x + (bounds.width - side) / 2;
  const top = bounds.y + (bounds.height - side) / 2;
  // The planner opens on a 96-block window around the camera's focus; clicks are within that window.
  const at = (column: number, row: number) => ({ x: left + column / 96 * side, y: top + row / 96 * side });

  for (const [column, row] of [[8, 12], [40, 12], [70, 20]] as const) {
    const point = at(column, row);
    await page.mouse.click(point.x, point.y);
  }
  await expect(planner.getByText('3 points. Keep clicking, or finish.')).toBeVisible();
  await planner.getByRole('button', { name: 'Finish' }).click();
  await expect(planner.getByText('Route 1')).toBeVisible();
  await planner.getByRole('button', { name: 'Build route 1' }).click();
  await expect(planner.getByText(/^Building: \d+ of \d+ blocks$/)).toBeVisible();
  await planner.getByRole('button', { name: 'Done' }).click();
  await expect(planner).toBeHidden();
  expect(errors).toEqual([]);
});
