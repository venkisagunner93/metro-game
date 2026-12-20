/* Entry point for the main game screen: builds the 3D scene, wires the panels to it,
   and runs the frame loop. */

import { CameraRig } from './engine/camera-rig';
import { isCameraKey } from './engine/camera-model';
import { SkyCycle } from './engine/sky-cycle';
import { createWorldScene, type WorldScene } from './engine/world-scene';
import { CameraPanel, ZOOM_IN_FACTOR, ZOOM_OUT_FACTOR } from './ui/camera-panel';
import { isTypingTarget, requireElement } from './ui/dom';
import { SPEED_OPTIONS, STARTING_SPEED, type GameSpeed } from './ui/game-speed';
import { PillButtonGroup } from './ui/pill-buttons';
import { STARTING_OPTIONS, STARTING_TOOL } from './ui/tool-catalog';
import { ToolRail } from './ui/tool-rail';

/** Frames longer than this (a background tab, a breakpoint) are capped so nothing jumps. */
const LONGEST_FRAME_SECONDS = 0.05;

/** The calendar arrives with the simulation; until then the date stays on the design's first day. */
const STARTING_DATE = 'Mar 1, Year 1';

function startGame(): void {
  const stage = requireElement('map-stage', HTMLElement);
  const canvas = requireElement('map-canvas', HTMLCanvasElement);
  const loadingMessage = requireElement('loading-message', HTMLElement);
  const gameDate = requireElement('game-date', HTMLElement);

  let world: WorldScene;
  try {
    world = createWorldScene(canvas);
  } catch (error) {
    console.error(error);
    loadingMessage.textContent = 'The 3D engine could not start on this device.';
    return;
  }
  loadingMessage.hidden = true;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const skyCycle = new SkyCycle(world, stage, reducedMotion);
  const cameraRig = new CameraRig(world);
  const cameraPanel = new CameraPanel(cameraRig, skyCycle);

  let gameSpeed: GameSpeed = STARTING_SPEED;
  new PillButtonGroup<GameSpeed>(requireElement('speed-buttons', HTMLElement), SPEED_OPTIONS, gameSpeed, (speed) => { gameSpeed = speed; });

  new ToolRail(
    requireElement('tool-rail-buttons', HTMLElement),
    {
      dot: requireElement('tool-chip-dot', HTMLElement),
      title: requireElement('tool-chip-title', HTMLElement),
      hint: requireElement('tool-chip-hint', HTMLElement),
    },
    STARTING_TOOL,
    STARTING_OPTIONS,
    () => { /* tools act on the map once the city exists */ },
  );

  // Nothing to regenerate until the city generator exists.
  requireElement('new-city-button', HTMLButtonElement).disabled = true;

  const fitToStage = () => { world.resizeToFit(stage.clientWidth, stage.clientHeight); };
  new ResizeObserver(fitToStage).observe(stage);
  fitToStage();

  wireKeyboard(stage, cameraRig);

  let previousFrameTime = performance.now();
  let shownClock = '';
  const drawFrame = (frameTime: number) => {
    const secondsElapsed = Math.min(LONGEST_FRAME_SECONDS, (frameTime - previousFrameTime) / 1000);
    previousFrameTime = frameTime;

    skyCycle.update(secondsElapsed, gameSpeed > 0);
    cameraRig.update(secondsElapsed);
    world.render();
    cameraPanel.showCompass(cameraRig.compassDegrees);

    if (skyCycle.clockTime !== shownClock) {
      shownClock = skyCycle.clockTime;
      gameDate.textContent = `${STARTING_DATE}, ${shownClock}`;
    }
    requestAnimationFrame(drawFrame);
  };
  requestAnimationFrame(drawFrame);
}

/** Keys work while the map has focus: WASD/arrows move, Q/E turn, +/- zoom. */
function wireKeyboard(stage: HTMLElement, cameraRig: CameraRig): void {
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
  stage.addEventListener('keyup', (event) => { handleKey(event, false); });
  // Key-ups are missed while focus is elsewhere, so let go of everything on blur.
  stage.addEventListener('blur', () => { cameraRig.releaseAllKeys(); });
  // Clicking the map gives it focus, so the keys work straight away.
  stage.addEventListener('pointerdown', () => { stage.focus({ preventScroll: true }); });
}

startGame();
