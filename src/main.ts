// Point d'entrée : boucle de jeu, scènes, entrées, transition en damier.

import { createScreen } from './render/screen';
import { SCREEN } from './config';
import { PAL } from './palette';
import { profile, save } from './save';
import { xpForLevel } from './economy';
import { pointer } from './input';
import { synth } from './audio/synth';
import { music, sfx } from './audio/sfx';
import { fx } from './render/fx';
import { hud, HUD_H } from './render/hud';
import { updateToasts, drawToasts } from './render/toast';
import { updateBanner, drawBanner, clearBanner } from './render/banner';
import { settings } from './settings';
import { drawVignette } from './render/post';
import { resetCursor, drawCursor } from './render/cursor';
import { setNav, go, type SceneName } from './nav';
import type { Scene } from './scenes/scene';
import { lobbyScene } from './scenes/lobby';
import { blackjackScene } from './scenes/blackjack';
import { rouletteScene } from './scenes/roulette';
import { pokerScene } from './scenes/poker';
import { slotsScene } from './scenes/slots';
import { holdemScene } from './scenes/holdem';
import { duelLobbyScene } from './scenes/duelLobby';
import { duelHoldemScene } from './scenes/duelHoldem';
import { annexeScene } from './scenes/annexe';
import { scratchScene } from './scenes/scratch';
import { raceScene } from './scenes/race';
import { diceScene } from './scenes/dice';

const canvas = document.getElementById('game') as HTMLCanvasElement;
canvas.style.cursor = 'none';
const screen = createScreen(canvas);
const ctx = screen.ctx;

const SCENES: Record<SceneName, Scene> = {
  lobby: lobbyScene,
  blackjack: blackjackScene,
  roulette: rouletteScene,
  poker: pokerScene,
  slots: slotsScene,
  holdem: holdemScene,
  duelLobby: duelLobbyScene,
  duelHoldem: duelHoldemScene,
  annexe: annexeScene,
  scratch: scratchScene,
  race: raceScene,
  dice: diceScene,
};

let current: Scene = lobbyScene;
let currentName: SceneName = 'lobby';

// Transition : damier de carrés qui recouvre l'écran (0→1), bascule, puis révèle (1→2).
let wipe = 0;
let wipePending: SceneName | null = null;
let wipeSwitched = false;

setNav((name) => {
  if (name === currentName || wipePending) return;
  wipePending = name;
  wipeSwitched = false;
  wipe = 0.0001;
  sfx.whoosh();
});

function switchNow(name: SceneName): void {
  current.exit?.();
  fx.reset();
  clearBanner();
  current = SCENES[name];
  currentName = name;
  hud.showBack = name !== 'lobby';
  hud.backTo = current.parent ?? 'lobby';
  hud.title = current.title;
  current.enter?.();
}

hud.showBack = false;
hud.title = '';
current.enter?.();

// Harnais de debug : ?scene=blackjack&act=1&warp=2 — scène directe, action jouée,
// simulation avancée de N secondes avant la première frame (captures d'écran).
// ?chips=N crédite le compte, ?niv=N règle le niveau (XP) — persistés en sauvegarde.
const params = new URLSearchParams(location.search);
const chipsParam = params.get('chips');
if (chipsParam !== null) {
  profile.chips = Math.max(0, Math.floor(Number(chipsParam)) || 0);
  save();
}
const nivParam = params.get('niv');
if (nivParam !== null) {
  profile.xp = xpForLevel(Math.max(1, Math.min(99, Math.floor(Number(nivParam)) || 1)));
  save();
}
const sceneParam = params.get('scene') as SceneName | null;
if (sceneParam && SCENES[sceneParam]) switchNow(sceneParam);
if (params.get('act')) current.demo?.();
const dbgParam = params.get('dbg');
if (dbgParam) current.debug?.(dbgParam);
const pxParam = params.get('px');
if (pxParam !== null) {
  pointer.x = Number(pxParam) || 0;
  pointer.y = Number(params.get('py') ?? '0') || 0;
}
const warp = parseFloat(params.get('warp') ?? '0');
if (warp > 0) {
  for (let i = 0; i < warp * 60; i++) {
    current.update(1 / 60);
    fx.update(1 / 60);
    updateToasts(1 / 60);
    updateBanner(1 / 60);
    hud.update(1 / 60);
  }
}

// ------------------------------------------------------------------ entrées

canvas.addEventListener('pointerdown', (e) => {
  synth.unlock();
  const p = screen.toInternal(e.clientX, e.clientY);
  pointer.x = p.x;
  pointer.y = p.y;
  pointer.down = true;
  if (wipePending) return;
  if (p.y < HUD_H) {
    hud.click(p.x, p.y);
    return;
  }
  current.down?.(p.x, p.y, e.button === 2);
});

window.addEventListener('pointerup', (e) => {
  pointer.down = false;
  const p = screen.toInternal(e.clientX, e.clientY);
  current.up?.(p.x, p.y);
});

canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    if (!wipePending) current.wheel?.(e.deltaY);
  },
  { passive: false },
);

canvas.addEventListener('pointermove', (e) => {
  const p = screen.toInternal(e.clientX, e.clientY);
  pointer.x = p.x;
  pointer.y = p.y;
  current.move?.(p.x, p.y);
});

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('keydown', (e) => {
  synth.unlock();
  if (e.code === 'Space') e.preventDefault();
  if (wipePending) return;
  if (e.key.length === 1) current.keyChar?.(e.key);
  const consumed = current.key?.(e.code);
  if (!consumed && e.code === 'Escape' && currentName !== 'lobby') go(current.parent ?? 'lobby');
});

// ------------------------------------------------------------------ transition

const WIPE_CELL = 24;
const WIPE_COLS = Math.ceil(SCREEN.width / WIPE_CELL);
const WIPE_ROWS = Math.ceil(SCREEN.height / WIPE_CELL);

function drawWipe(c: CanvasRenderingContext2D): void {
  if (wipe <= 0) return;
  const k = wipe <= 1 ? wipe : 2 - wipe;
  c.fillStyle = PAL.black;
  for (let gy = 0; gy < WIPE_ROWS; gy++) {
    for (let gx = 0; gx < WIPE_COLS; gx++) {
      const thresh = (gx + gy) / (WIPE_COLS + WIPE_ROWS - 2);
      const local = Math.min(1, Math.max(0, (k - thresh * 0.5) / 0.5));
      if (local <= 0) continue;
      // Losange qui grandit au centre de la cellule.
      const cx = gx * WIPE_CELL + WIPE_CELL / 2;
      const cy = gy * WIPE_CELL + WIPE_CELL / 2;
      const r = Math.ceil((local * WIPE_CELL * 0.75) / 2) * 2;
      for (let dy = -r; dy <= r; dy++) {
        const w = r - Math.abs(dy);
        c.fillRect(Math.round(cx - w), Math.round(cy + dy), w * 2 + 1, 1);
      }
    }
  }
}

// ------------------------------------------------------------------ boucle

let last = performance.now();

function frame(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;

  // Gel d'image (animations abusées) : le jeu se fige, l'interface continue.
  const frozen = fx.tickHitstop(dt);
  // Mode rapide : le jeu (scène + effets) tourne plus vite, pas l'interface.
  // Ralenti de célébration par-dessus : les gros gains s'étirent.
  const gdt = (settings.fast ? dt * 1.6 : dt) * fx.timeScale(dt);
  if (!frozen) {
    current.update(gdt);
    fx.update(gdt);
  }
  updateToasts(dt);
  updateBanner(dt);
  hud.update(dt);
  music.update();

  if (wipePending) {
    wipe += dt / 0.24;
    if (wipe >= 1 && !wipeSwitched) {
      wipeSwitched = true;
      switchNow(wipePending);
    }
    if (wipe >= 2) {
      wipe = 0;
      wipePending = null;
    }
  }

  resetCursor();
  const [ox, oy] = fx.offset();
  ctx.save();
  // Coup de zoom : tout le monde pousse vers l'avant, centré sur l'écran.
  const zoom = fx.zoomScale();
  if (zoom > 1.001) {
    ctx.translate(240, 135);
    ctx.scale(zoom, zoom);
    ctx.translate(-240, -135);
  }
  ctx.translate(ox, oy);
  current.draw(ctx);
  fx.drawWorld(ctx);
  ctx.restore();
  drawVignette(ctx);
  drawBanner(ctx);
  hud.draw(ctx);
  drawToasts(ctx);
  fx.drawOverlay(ctx);
  drawWipe(ctx);
  drawCursor(ctx);

  requestAnimationFrame(frame);
}

// Première frame dessinée tout de suite (pas d'écran noir au chargement).
frame(last);
