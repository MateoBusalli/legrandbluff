// Contrat d'une scène. La boucle principale route mise à jour, dessin et entrées.

import type { SceneName } from '../nav';

export interface Scene {
  /** Titre affiché dans la barre du haut (vide pour la salle). */
  title: string;
  /** Scène de retour du bouton ← (la salle par défaut). */
  parent?: SceneName;
  enter?(): void;
  /** Appelé en quittant la scène (rendre les mises non jouées, couper les sons…). */
  exit?(): void;
  update(dt: number): void;
  draw(ctx: CanvasRenderingContext2D): void;
  /** Clic / toucher (right = clic droit, pour reprendre un jeton). */
  down?(x: number, y: number, right: boolean): void;
  up?(x: number, y: number): void;
  move?(x: number, y: number): void;
  /** Molette (listes déroulantes). */
  wheel?(dy: number): void;
  /** Renvoie true si la touche a été consommée (sinon Échap ramène à la salle). */
  key?(code: string): boolean | void;
  /** Caractère tapé (saisie de pseudo, de code de salon…). */
  keyChar?(ch: string): void;
  /** Harnais de debug (?scene=…&act=1) : joue une action représentative. */
  demo?(): void;
  /** Harnais de debug (?dbg=…) : état interne à exposer (onglet d'overlay…). */
  debug?(arg: string): void;
}
