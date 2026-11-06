import { SCREEN } from '../config';

/** Canvas à résolution interne fixe, agrandi par un facteur entier (pixels nets). */
export interface Screen {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  /** Facteur d'agrandissement en pixels physiques. */
  scale: number;
  /** Convertit des coordonnées client (événement) en coordonnées internes (flottantes). */
  toInternal(clientX: number, clientY: number): { x: number; y: number };
}

export function createScreen(canvas: HTMLCanvasElement): Screen {
  canvas.width = SCREEN.width;
  canvas.height = SCREEN.height;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Canvas 2D indisponible');
  ctx.imageSmoothingEnabled = false;

  const screen: Screen = {
    canvas,
    ctx,
    scale: 1,
    toInternal(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      return {
        x: ((clientX - rect.left) / rect.width) * SCREEN.width,
        y: ((clientY - rect.top) / rect.height) * SCREEN.height,
      };
    },
  };

  const resize = () => {
    const dpr = window.devicePixelRatio || 1;
    const availW = window.innerWidth * dpr;
    const availH = window.innerHeight * dpr;
    const fit = Math.min(availW / SCREEN.width, availH / SCREEN.height);
    // Facteur entier en pixels physiques : chaque pixel du jeu fait exactement k×k pixels écran.
    const k = fit >= 1 ? Math.floor(fit) : fit;
    screen.scale = k;
    const cssW = (SCREEN.width * k) / dpr;
    const cssH = (SCREEN.height * k) / dpr;
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    canvas.style.left = `${Math.floor((window.innerWidth - cssW) / 2)}px`;
    canvas.style.top = `${Math.floor((window.innerHeight - cssH) / 2)}px`;
  };
  resize();
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 150));
  window.visualViewport?.addEventListener('resize', resize);
  return screen;
}

export function createOffscreen(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D indisponible');
  ctx.imageSmoothingEnabled = false;
  return { canvas, ctx };
}
