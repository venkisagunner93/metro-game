/* Entry point for the main game screen: builds the model, the 3D scene and every panel,
   wires them together, and runs the frame loop. */

import '../styles/game.css';
import { GRID_SIZE, HALF_GRID } from '../config';
import { FreewayPlanBook } from '../game/freeway-planning/freeway-plan-book';
import { GameSession } from '../game/game-session';
import { People } from '../game/people/people';
import { IndexedDbSaveBackend, MemorySaveBackend, SaveGame } from '../game/save-game';
import { SimulationClock, streetCarsFor } from '../game/simulation-clock';
import { applyCameraViewFromAddress, installTestHandle } from '../game/test-handle';
import { ToolController } from '../game/tools/tool-controller';
import { CityModel } from '../model/city/city-model';
import { SystemRandom } from '../model/shared/random';
import { CameraRig } from '../render/scene/camera-rig';
import { isCameraKey } from '../render/scene/camera-model';
import { CityRenderer } from '../render/city-renderer';
import { MapPointer } from '../render/scene/map-pointer';
import { SkyCycle } from '../render/scene/sky-cycle';
import { createWorldScene, type WorldScene } from '../render/scene/world-scene';
import { AlertsPanel } from '../ui/alerts-panel';
import { CameraPanel, ZOOM_IN_FACTOR, ZOOM_OUT_FACTOR } from '../ui/camera-panel';
import { isTypingTarget, requireElement } from '../ui/dom-helpers';
import { FreewayPlannerPanel } from '../ui/freeway-planner-panel';
import { PeoplePanel } from '../ui/people-panel';
import { SelectionPanel } from '../ui/selection-panel';
import { StatusBar } from '../ui/status-bar';
import { ToolRail } from '../ui/tool-rail';

/** Frames longer than this (a background tab, a breakpoint) are capped so nothing jumps. */
const LONGEST_FRAME_SECONDS = 0.05;
/** While idle, frames are this far apart, so the cap is looser. */
const LONGEST_IDLE_FRAME_SECONDS = 0.15;
/** With nothing happening, redraw this often instead of every display frame. */
const IDLE_FRAME_INTERVAL_MS = 100;
/** Input keeps the game at full frame rate for this long afterwards. */
const ACTIVE_AFTER_INPUT_MS = 1000;
/** Street cars on screen before the simulation has run. */
const STARTING_STREET_CARS = 14;
/** The city is saved this often, and whenever the page is hidden. */
const AUTOSAVE_INTERVAL_MS = 20_000;
/** Following a link off the map waits at most this long for the city to be saved. */
const SAVE_BEFORE_LEAVING_LIMIT_MS = 3_000;
/** If the saved city takes longer than this to load, the loading message says what's happening. */
const SLOW_LOAD_NOTICE_MS = 4_000;

async function startGame(): Promise<void> {
  const stage = requireElement('map-stage', HTMLElement);
  const canvas = requireElement('map-canvas', HTMLCanvasElement);
  const loadingMessage = requireElement('loading-message', HTMLElement);

  let world: WorldScene;
  try {
    world = createWorldScene(canvas);
  } catch (error) {
    console.error(error);
    loadingMessage.textContent = 'The 3D engine could not start on this device.';
    return;
  }

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const random = new SystemRandom();

  // A city starts as empty land with ten people. Port Ashford, ready built, is still there for
  // tests and comparisons: add ?start=port-ashford to the address.
  const startsBuilt = new URLSearchParams(window.location.search).get('start') === 'port-ashford';

  // Model: the simulated city; renderer: draws it.
  const model = new CityModel(random);
  const people = new People();
  const startCity = () => {
    if (startsBuilt) model.newCity();
    else model.startEmpty();
    people.reset();
  };
  const renderer = new CityRenderer(world, model, random, reducedMotion);
  const skyCycle = new SkyCycle(world, stage, reducedMotion);
  const cameraRig = new CameraRig(world);

  // Game: the player's tools and the clock.
  const session = new GameSession();
  const toolController = new ToolController(model, session, renderer.overlays);
  const mapPointer = new MapPointer(canvas, world.camera, toolController);
  const planBook = new FreewayPlanBook(model, renderer, session);

  // Carry on with the saved city, or start a new one.
  const saveGame = new SaveGame(model, planBook, (await IndexedDbSaveBackend.open()) ?? new MemorySaveBackend(), GRID_SIZE);
  const slowLoadNotice = setTimeout(() => {
    loadingMessage.textContent = 'Still loading your saved city… If this doesn\u2019t finish, close other tabs of the game and reload.';
  }, SLOW_LOAD_NOTICE_MS);
  const loaded = await saveGame.load().finally(() => { clearTimeout(slowLoadNotice); }).catch((error: unknown) => {
    console.warn('The saved city could not be loaded; starting a new one', error);
    return false;
  });
  if (!loaded) startCity();
  renderer.sync();
  renderer.syncTraffic(loaded ? streetCarsFor(model.simulation.statistics().population) : STARTING_STREET_CARS);
  loadingMessage.hidden = true;
  const clock = new SimulationClock(model, session, () => {
    renderer.syncTraffic(streetCarsFor(model.simulation.statistics().population));
    planBook.refreshOverlay();
  });

  // Panels.
  const cameraPanel = new CameraPanel(cameraRig, skyCycle);
  const planner = new FreewayPlannerPanel(stage, model, planBook, session, () => { toolController.cancelDrawing(); }, () => {
    // The orbit target in world units, as a block position.
    const target = world.controls.target;
    return [target.x + HALF_GRID, target.z + HALF_GRID];
  });
  const toolRail = new ToolRail(
    requireElement('tool-rail-buttons', HTMLElement),
    { dot: requireElement('tool-chip-dot', HTMLElement), title: requireElement('tool-chip-title', HTMLElement), hint: requireElement('tool-chip-hint', HTMLElement) },
    session,
    model.treasury,
    () => { planner.open(); },
  );
  new StatusBar(model, session, () => skyCycle.clockTime, () => people.count);
  new PeoplePanel(requireElement('people-panel', HTMLElement), people, session);
  new AlertsPanel(requireElement('alerts', HTMLElement), model, session);
  new SelectionPanel(requireElement('selection-panels', HTMLElement), model, session);

  requireElement('new-city-button', HTMLButtonElement).addEventListener('click', () => {
    toolController.cancelDrawing();
    startCity();
    saveGame.startNewCity();
    void saveGame.save();
    session.clearSelection();
    renderer.sync();
    renderer.syncTraffic(STARTING_STREET_CARS);
    planBook.refreshOverlay();
  });

  const fitToStage = () => { world.resizeToFit(stage.clientWidth, stage.clientHeight); };
  new ResizeObserver(fitToStage).observe(stage);
  fitToStage();

  // End-to-end tests read the game through this handle; it exists in development builds only.
  if (import.meta.env.DEV) {
    installTestHandle(model, session, people, {
      view: { camera: world.camera, target: world.controls.target },
      canvas,
      renderStats: () => ({
        drawCalls: world.renderer.info.render.calls,
        triangles: world.renderer.info.render.triangles,
        pendingBuilds: renderer.chunks.pendingBuilds,
        levels: renderer.chunks.levelCounts(),
        cars: renderer.carCount,
      }),
      saveNow: () => saveGame.save(),
      settleRendering: () => { renderer.settle(); },
      buildFreeway: (points) => {
        planBook.add(points, []);
        const plan = planBook.plans[planBook.plans.length - 1];
        if (!plan) return;
        planBook.build(plan.id);
        model.freeways.completeRoute(plan.id);
        planBook.refreshOverlay();
      },
    });
    if (window.metroTest) applyCameraViewFromAddress(window.metroTest, new URLSearchParams(window.location.search));
  }

  // Escape first finishes whatever is being drawn; pressed again, it puts the tool down.
  wireKeyboard(stage, cameraRig, () => {
    toolRail.closeMenus();
    if (toolController.isDrawing) toolController.cancelDrawing();
    else if (session.tool !== 'select' && session.tool !== 'look') session.selectTool('select');
  });

  // Track input so an idle game can drop to a low frame rate.
  let lastInputTime = performance.now();
  const markInput = () => { lastInputTime = performance.now(); };
  for (const type of ['pointermove', 'pointerdown', 'wheel', 'keydown'] as const) stage.addEventListener(type, markInput, { passive: true });
  world.controls.addEventListener('change', markInput);
  session.subscribe(markInput);

  clock.start();
  const stopAutosave = saveGame.startAutosave(AUTOSAVE_INTERVAL_MS);
  saveBeforeFollowingLinks(saveGame);
  // Back from the back/forward cache (the browser's Back button): carry on saving.
  window.addEventListener('pageshow', (event) => { if (event.persisted) saveGame.resume(); });
  let previousFrameTime = performance.now();
  const drawFrame = (frameTime: number) => {
    requestAnimationFrame(drawFrame);
    // The planner covers the whole map: nothing behind it needs drawing.
    if (planner.isOpen) { previousFrameTime = frameTime; return; }
    const isActive = session.speed > 0 || renderer.isAnimating || frameTime - lastInputTime < ACTIVE_AFTER_INPUT_MS;
    if (!isActive && frameTime - previousFrameTime < IDLE_FRAME_INTERVAL_MS) return;
    const longestFrame = isActive ? LONGEST_FRAME_SECONDS : LONGEST_IDLE_FRAME_SECONDS;
    const secondsElapsed = Math.min(longestFrame, (frameTime - previousFrameTime) / 1000);
    previousFrameTime = frameTime;
    skyCycle.update(secondsElapsed, session.speed > 0);
    cameraRig.update(secondsElapsed);
    // The simulation works hardest where the player is looking.
    model.simulation.activity.setFocus(world.controls.target.x + HALF_GRID, world.controls.target.z + HALF_GRID);
    renderer.sync();
    // While zoning, the cells along roads off the grid show as a grid.
    renderer.overlays.showZoningGrid(session.tool === 'zone' ? model.map.frontage : null);
    renderer.update(secondsElapsed, session.speed);
    world.render();
    cameraPanel.showCompass(cameraRig.compassDegrees);
  };
  requestAnimationFrame(drawFrame);

  window.addEventListener('pagehide', () => {
    clock.stop();
    stopAutosave();
    mapPointer.dispose();
    world.dispose();
  });
}

/**
 * Links to other pages of the game (the District and City layers) save the city first, then go.
 * Without this, the save started as the page leaves would be cut off, or left half done and locking
 * the saved city while the page sits in the back/forward cache.
 */
function saveBeforeFollowingLinks(saveGame: SaveGame): void {
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
    if (!(link instanceof HTMLAnchorElement) || (link.target && link.target !== '_self')) return;
    const destination = new URL(link.href, window.location.href);
    if (destination.origin !== window.location.origin) return;
    event.preventDefault();
    void saveGame.saveBeforeLeaving(SAVE_BEFORE_LEAVING_LIMIT_MS).finally(() => { window.location.href = destination.href; });
  });
}

/** Keys work while the map has focus: WASD/arrows move, Q/E turn, +/- zoom. Escape works anywhere. */
function wireKeyboard(stage: HTMLElement, cameraRig: CameraRig, onEscape: () => void): void {
  const handleKey = (event: KeyboardEvent, isDown: boolean) => {
    if (isTypingTarget(event.target)) return;
    const key = event.key.toLowerCase();
    if (isCameraKey(key)) {
      event.preventDefault();
      cameraRig.setKeyHeld(key, isDown);
    } else if (isDown && (key === '+' || key === '=')) {
      cameraRig.zoom(ZOOM_IN_FACTOR);
    } else if (isDown && (key === '-' || key === '_')) {
      cameraRig.zoom(ZOOM_OUT_FACTOR);
    }
  };
  stage.addEventListener('keydown', (event) => { handleKey(event, true); });
  // Escape works wherever focus is (a tool button, say), unless something open used it already.
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !event.defaultPrevented && !isTypingTarget(event.target)) onEscape();
  });
  stage.addEventListener('keyup', (event) => { handleKey(event, false); });
  // Key-ups are missed while focus is elsewhere, so let go of everything on blur.
  stage.addEventListener('blur', () => { cameraRig.releaseAllKeys(); });
  // Clicking the map gives it focus, so the keys work straight away.
  stage.addEventListener('pointerdown', (event) => {
    if (event.target instanceof HTMLCanvasElement) stage.focus({ preventScroll: true });
  });
}

startGame().catch((error: unknown) => { console.error(error); });
