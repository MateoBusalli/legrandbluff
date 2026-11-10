# Le Grand Bluff — document de reprise

> Ce fichier suffit pour reprendre le projet. À mettre à jour à chaque jalon.

## 1. Pitch et intention

**Le Grand Bluff** est un casino 8-bit en pixel art, jouable au navigateur, **sans argent
réel**. Cinq jeux : blackjack, roulette européenne, Texas hold'em contre le patron, vidéo poker, machine à sous.
Une seule monnaie : des jetons persistés en localStorage.

Trois directives, dans cet ordre :

1. **SATISFAISANT** — chaque action a un son, une animation, une récompense visuelle.
   Cartes qui glissent et se retournent, bille qui cliquette, compteurs qui roulent,
   pluies de pièces, secousses d'écran.
2. **OVERKILL** — plus de soin que nécessaire : enseigne néon qui grésille, ampoules
   chenillard sur la machine à sous, suspense scénarisé sur le 3ᵉ rouleau, musique
   lounge générative, bonus quotidien à série, succès, stats par jeu.
3. **ADDICTIF** — boucles courtes (remiser en 1 clic, Espace pour rejouer), XP sur
   chaque mise, niveaux qui relèvent la mise max, quitte-ou-double au poker,
   presque-jackpots assumés à la machine.

Référence visuelle : Balatro et Overcue (`../billard-game`) — mêmes recettes :
résolution interne 480×270 agrandie au facteur entier, palette unique ~32 couleurs,
police bitmap maison, audio 100 % synthétisé, zéro asset.

## 2. Règles des jeux

### Blackjack (`scenes/blackjack.ts`)
- Sabot de 6 jeux, remélangé sous 78 cartes restantes (annoncé).
- Blackjack naturel paie 3:2. Croupier reste à 17 (même soft).
- Doubler sur 2 cartes. Séparer une paire (une fois) ; as séparés = 1 carte chacun.
- Pas d'assurance ni d'abandon (volontairement : flux tendu).
- Quitter en cours de manche rembourse les mises engagées.

### Roulette (`scenes/roulette.ts`, `game/roulette.ts`)
- Européenne (un seul zéro). Plein 35:1, **à cheval 17:1** (frontière entre deux
  numéros), **carré 8:1** (croisement de quatre), douzaines/colonnes 2:1, chances simples 1:1.
- On sélectionne un jeton, on clique les cases — ou les frontières/croisements,
  marqués d'une croix dorée au survol ; clic droit reprend.
- **Survol de groupe** : survoler NOIR (ou pair, douzaine, colonne…) éclaire toutes
  les cases couvertes ; une frontière éclaire ses deux numéros, un carré ses quatre.
- **Numéro chaud** affiché sous l'historique (celui qui insiste).
- La bille est **décidée d'avance** (tirage uniforme honnête), l'animation converge
  vers la case : cliquetis au passage des cases, ticker du numéro courant au moyeu.
- Historique des 12 derniers numéros.

### Texas hold'em (`scenes/holdem.ts`, `game/holdem.ts`)
- Tête-à-tête contre **le patron** (IA). Cave fixe de 20 blindes chacun, blinde choisie
  avant la main (bornée par le niveau). Donneur alterné, petite blinde au donneur.
- No-limit simplifié : se coucher, passer/suivre, relancer (≈ ⅔ du pot), tapis.
  Maximum 4 relances par rue, pas de side-pots (tapis égaux).
- Évaluateur complet 5-parmi-7 avec départage (catégorie + kickers en base 15).
- IA : force de main heuristique (préflop façon Chen, postflop par catégorie + tirage
  couleur), décision par cote du pot, bluffs rares, pièges occasionnels. Elle parle
  (bulles), fume le cigare, et ses cartes restent cachées quand elle se couche.
- Tapis payé = cartes retournées et tableau déroulé automatiquement.

### Vidéo poker (`scenes/poker.ts`)
- « Valets ou mieux », table 1/2/3/4/6/9/25/50/250 (×mise).
- Après un gain : **quitte ou double** (carte plus haute que le croupier, égalité
  rejouée), jusqu'à 5 fois, la maison dit stop ensuite.
- Pré-sélection automatique des 5 cartes si la main servie paie déjà.

### L'Annexe (`scenes/annexe.ts`) — l'arrière-salle foraine

Deuxième salle, porte en bas à gauche de la grande salle (ou touche 6). Guirlandes
qui clignotent, plancher de bois, trois échoppes à auvent rayé. Le bouton ← de la
barre ramène à l'annexe depuis ses jeux (`Scene.parent` + `hud.backTo`). Une porte
jumelle à droite mène au DUEL EN LIGNE (touche 7). Succès CURIEUX à l'entrée.

### Grattage (`scenes/scratch.ts`, `game/scratch.ts`)
- 4 gammes : CUIVRE 20 (niv 1), ARGENT 100 (niv 3), OR 500 (niv 6), PLATINE 2 500
  (niv 8) — prix ×10 en salle VIP. Trois symboles identiques = gain (×1 à ×200).
- **L'issue est tirée d'abord** (table de lots, RTP ≈ 90 %, ~33 % de tickets gagnants,
  vérifié par Monte-Carlo), la grille construite ensuite : gagnant = exactement 3 du
  symbole, perdant = jamais de triple MAIS deux paires dont une de gros lot — le
  « il en manquait un » est fabriqué exprès, comme les vrais tickets.
- **Grattage physique** : la pellicule part par sous-carrés de 4 px sous le curseur
  (poussière argentée, son de raclage), le symbole apparaît morceau par morceau ;
  une case se révèle à 62 % grattée. TOUT GRATTER pour les pressés. La deuxième
  occurrence d'un symbole ≥ ×10 déclenche la tension (étincelles + message).
- XP comptée à moitié (comme la machine : tours trop rapides). Succès SOUS LA
  POUSSIÈRE (×20+) et BILLET EN OR (×200).

### Les courses (`scenes/race.ts`, `game/race.ts`)
- Six canassons (24 noms), poids cachés, **cotes affichées honnêtes** : marge maison
  ~15 % (`cote = 0.85/p`, bornée [1.2, 20] — l'espérance ne dépasse jamais 1, vérifié).
- On clique un couloir pour miser dessus (clic droit reprend), plusieurs chevaux
  possibles. Gain = mise × cote du gagnant.
- Le gagnant est **tiré selon les vraies probabilités avant le départ** ; les temps
  d'arrivée placent un rival collé au gagnant (photo finish possible : flash + gel
  + « PHOTO FINISH… »). L'animation ajoute des remontées sinusoïdales qui s'annulent
  à l'arrivée : l'ordre final est exact, le milieu de course chahute.
- Trompette d'appel au départ, sabots, poussière, commentaires (« X PREND LA TÊTE ! »,
  « DERNIÈRE LIGNE DROITE ! »), tribunes en points colorés, poteau en damier.
- Succès PREMIER GALOP (gagner) et OUTSIDER (cote ≥ 8).

### La cage aux dés (`scenes/dice.ts`, `game/dice.ts`)
- Chuck-a-luck : mises sur 1–6, chaque dé qui montre le numéro paie 1:1
  (RTP 92,1 %), case TRIPLE à 30:1 (RTP 86,1 %).
- La cage (barreaux dorés qui tournent, cliquetis) ballotte trois dés aux faces
  qui défilent, puis les lâche un par un : chute, double rebond, squash à l'impact.
- Cases gagnantes qui clignotent avec le compte (« 2 DÉS ! »), historique des
  derniers lancers, TRIPLE ! en fanfare même sans mise dessus.
- Succès TROIS SUR TROIS (3 dés sur votre numéro) et LE TRIPLE (toucher la case TRIPLE).

### Machine à sous (`scenes/slots.ts`)
- 3 rouleaux, 1 ligne. 777 ×100, ♦♦♦ ×50, ★★★ ×25, BAR ×15, cloche ×8,
  cerise×3 ×5, citron×3 ×4, 2 cerises ×2, 1 cerise ×1.
- Tirage par table de probabilités fixes (`drawOutcome`), retour ≈ 92 % hors jackpot —
  la maison prend sa part. L'affichage est fidèle au tirage ; les pertes injectent
  25 % de presque-jackpots (7-7-X). L'XP de la machine compte à moitié.
- **Suspense** : si deux gros symboles s'alignent, le 3ᵉ rouleau ralentit (+1,6 s).
- **Façade v2** : fronton à rayons, afficheurs « verre rouge » à digits fantômes
  (jackpot + gains), bezel doré vissé, reflet de vitre, ligne de paiement marquée,
  fente du tiroir + pièces qui brillent, ampoules d'angle, voisine HORS SERVICE en
  silhouette, halo au sol.

## 3. Économie et méta (`economy.ts`, `save.ts`, `game/settle.ts`, `game/missions.ts`)

- Départ : 500 jetons. **XP = total misé** ; seuil du niveau n : `1000·(n-1)^2,6`
  (courbe longue : un niveau se mérite sur plusieurs sessions).
- La mise max par position suit le niveau : 100, 250, 500, 1 000, 2 500… jusqu'à 100 000.
- **Niveaux titrés** (NOVICE → ROI DU GRAND BLUFF) ; chaque montée paie `250 × niveau` jetons.
- **Missions du jour** : 3 objectifs tirés de la date parmi 11 genres (les trois jeux
  de l'annexe ont les leurs : gratter 3 tickets, jouer 3 courses, 5 lancers de cage),
  mis à l'échelle du niveau, récompense en jetons. Progression alimentée par
  `settle()`, affichée sur le tableau mural de la salle et dans l'onglet STATS.
  **Les trois faites débloquent une 4ᵉ mission DORÉE** : objectif ×2, prime ×4.
- **Quinté du jour** : cinq numéros de roulette offerts chaque jour (tirés de la date),
  affichés sur un ticket dans la scène roulette — le premier qui sort paie 250 × niveau
  (plafond 2 500), une fois par jour.
- **Bonus de série** : à partir de 3 victoires d'affilée, chaque gain net prend
  +5 % par cran (plafonné +25 %) — la flamme ★ SÉRIE de la barre du haut paie vraiment.
- **Salle VIP** (niveau 8, interrupteur sous l'enseigne) : mises, jetons et plafonds ×10,
  tapis et feutrines pourpres (`theme.ts`), badge VIP en HUD, succès HAUTE SOCIÉTÉ.
- **Jackpot qui déborde** (> 5 000) : la borne MACHINE tremble dans la salle, son
  contour clignote, le tableau mural s'affole, l'afficheur et le chenillard s'emballent.
- **Tiroir physique** à la machine : les pièces gagnées tombent et s'empilent vraiment
  (par colonnes), persistent entre les tours, et se raflent d'un clic (vol vers le compteur).
- **Journal des mains** au hold'em : les 24 dernières mains, cartes du patron TOUJOURS
  révélées — même quand il s'est couché. Ses bluffs sont à nu (molette pour défiler).
- **Jackpot progressif** : chaque tour de machine ajoute 10 % de la mise ; le 777 rafle
  `×100 + jackpot` puis le pot repart à 1 000. Affiché dans la salle et sur la machine.
- Bonus quotidien : 200 + 100 par jour de série (plafond 1 000).
- Fauché (< 5 jetons) : « prêt du patron » +100, compteur de honte persistant.
- `settle(jeu, misé, rendu)` centralise : crédit, stats, XP, niveau, succès, missions.
- 27 succès (`achievements.ts`) avec descriptions, onglet SUCCÈS de la salle.
- **Niveaux titrés** étendus jusqu'au 13 (EMPEREUR DU TAPIS, LE PATRON VOUS CRAINT,
  MYTHE DU PIXEL).
- L'onglet STATS liste les **8 jeux** ; les missions y tiennent en grille compacte 2×2.
- **Options** (onglet OPTIONS, fenêtre façon Overcue : ouverture animée, onglets à
  soulignement glissant, lignes entièrement cliquables, interrupteurs qui coulissent) :
  volume (slider attrapable + boutons −/+), musique, effets, secousses d'écran,
  mode rapide (jeu ×1,6), **animations abusées** (façon CloverPit : gel d'image,
  coup de zoom, ondes de choc — `fx.hitstop/punch/shockwave/bigWin`), effacement
  de la sauvegarde avec confirmation OUI/NON.
- **Roulette, animation v3 (après audit)** : plus AUCUN pilotage. Montée et descente
  100 % physiques (tics de déflecteurs qui ralentissent, déflecteur qui peut la cueillir),
  puis **crépitement** : à l'entrée de l'anneau, la bille garde son erre relative à la
  roue et suit un mouvement uniformément retardé `a = v²/2D` dont la distance D est
  choisie parmi les occurrences du numéro tiré (durée ~0,6–2 s) — elle s'arrête donc
  EXACTEMENT sur le résultat, continuité garantie par construction. Rebond par case,
  tics au passage, case gagnante qui clignote, bille à liseré noir.
- **Série de victoires** tous jeux confondus : « ★ SÉRIE ×N » dans la barre du haut
  (rouge à partir de 5, succès EN FEU), remise à zéro à la première perte.
- La barre d'XP du haut pulse en rose au-delà de 90 % du niveau.
- Favicon : jeton doré au 7 rouge, en data-URI SVG dans `index.html` (zéro asset).
- Sauvegarde : `localStorage` clé `tripot-save-v1` (profil) et `tripot-settings-v1` (réglages).

### Équité des tirages (réponse à « c'est hardcodé ? »)

Rien n'est truqué, tout vient de `Math.random` via `rng.ts` :
- **Blackjack / poker** : vrais jeux de cartes mélangés en Fisher-Yates.
- **Roulette** : `rint(0, 36)` uniforme ; l'animation de bille converge vers le résultat
  déjà tiré, elle ne le choisit pas.
- **Machine à sous** : tirage dans une table de probabilités **fixe** (`drawOutcome`),
  l'affichage est fidèle au tirage. Seule la *présentation* des pertes injecte 25 % de
  presque-jackpots (7-7-X) — le résultat, lui, était déjà perdu. Retour théorique ≈ 92 % (+ le jackpot progressif par-dessus). L'XP de la machine compte à moitié : le grind d'XP à la machine est mort.

### Audit (jalon 3) — bugs corrigés

1. Blackjack : REMISER pendant la phase de mise avalait les jetons déjà posés.
2. Roulette : REMISER pouvait dépasser la limite par case en s'empilant sur des mises existantes.
3. Poker : perdre le quitte-ou-double puis quitter la scène pendant l'animation rendait le pot
   (le règlement est désormais immédiat).
4. Machine : relancer pendant la fenêtre de paiement laissait un « phase=idle » planifié
   tomber au milieu du tour suivant (double tour possible).
5. Roulette : quitter en plein lancer laissait la bille flotter en l'air au retour.
6. La bannière de gain survivait au changement de scène.
7. Divers : `sched.clear()` systématique au début des actions qui relancent une manche.
8. Hold'em : `finishFold` était appelé avec les rôles inversés — se coucher faisait
   gagner le joueur, et le couchage du patron était annoncé comme le sien (trouvé par le joueur !).
9. Roulette : la bille pouvait « se téléporter » à l'entrée des rebonds — le premier
   rebond part désormais de sa position réelle, et la bille logée suit un angle continu.

## 3 bis. Duel hold'em en ligne (`server/relay.ts`, `src/net/`, `scenes/duelLobby.ts`, `scenes/duelHoldem.ts`)

Architecture retenue : **hôte-autoritaire sur relais WebSocket** (pattern Overcue).
- Le **relais** (Deno Deploy, gratuit) ne connaît rien au jeu : un code à 4 lettres met
  deux joueurs en relation, puis il recopie les messages. Déploiement :
  `~/Documents/grandbluff-relay.sh deploy` → `wss://grandbluff-relay.mateobusalli.deno.net`
  (adresse dans `src/net/relay.ts`, surchargée par `?relay=ws://localhost:8000` pour tester).
- L'**hôte est la banque** : il fait tourner le moteur pur (`game/holdemDuel.ts`) et pousse
  des **instantanés orientés** (« vous / lui ») ; l'invité affiche et renvoie `{t:'act'}`.
  L'information cachée est respectée : l'invité ne reçoit les cartes adverses qu'à l'abattage.
- Les **deux côtés passent par le même `applySnap`** : mêmes animations (diffs du tableau,
  flips, jetons), même économie — chacun débite/encaisse SES propres jetons au fil des
  instantanés, et `settle('holdem', …)` au résultat. Quitter en cours de main rembourse.
- Salon : UI reprise d'Overcue (pseudo mémorisé, code 4 cases, attente, erreurs
  unknown/full/expired/offline). Accès : bouton DUEL EN LIGNE sur la table de hold'em.
- Testé : relais (création/jonction/plein/inconnu/relai bidirectionnel/départ) et moteur
  (32 assertions : blindes, conservation du pot, fold, bornage des relances, runout tapis).
- Pourquoi pas WebRTC : au tour par tour la latence est indifférente, le WSS passe tous
  les NAT, et le relais fait 150 lignes. Le P2P reste la carte « zéro serveur » future.

## 4. Architecture

```
src/
  main.ts            boucle, routage des entrées, transition en damier, harnais debug
  config.ts          résolution, constantes d'économie
  palette.ts         palette unique (~32 couleurs)
  nav.ts             go('scene') sans import circulaire
  economy.ts         XP, niveaux, mises max, débits/crédits
  save.ts            profil persisté ; settings.ts à part
  achievements.ts    définitions + unlock() → toast
  game/              logique pure : deck/sabot/évaluateur poker, roulette,
                     settle (règlement + payoutFlight : jetons qui volent vers le compteur)
  render/            screen (pixel-perfect), font (bitmap), ui (boutons à relief, plaques,
                     dock commun, jetons à valeur imprimée), cards (sprites animés avec saut),
                     fx (particules/shake/flash/vols de jetons en Bézier), banner (bandeau de
                     gain à rayons), cursor (curseur pixel flèche/main), toast, hud
                     (pastille de jetons + barre d'XP), post, chipPicker
  audio/             synth (oscillateurs + bruit), sfx (tous les sons + musique générative)
  scenes/            lobby, blackjack, roulette, poker, slots (scene.ts = contrat)
```

### Système UI (jalon 2 — passe de qualité)

- **Dock commun** (`drawDock`, y = 220) : toutes les tables rangent sélecteur de jetons,
  lecture de mise et boutons d'action dans la même bande en bas — l'œil sait toujours où agir.
- **Boutons à relief** : secondaires sombres biseautés, action principale en OR plein
  (`primary: true`), enfoncement de 2 px au clic, raccourci affiché sous le libellé.
- **Curseur pixel maison** : flèche crème, main sur tout élément cliquable
  (`requestHand()` appelé par les widgets au survol).
- **Transition en damier** : losanges noirs qui recouvrent puis révèlent (`drawWipe`).
- **Bannière de gain** (`banner()`) : bandeau central qui claque, rayons tournants
  pour les gros gains ; utilisée par les quatre jeux.
- **Jetons qui volent** (`fx.chipFly`) : mise posée = jeton qui vole du sélecteur vers la
  case/le rond ; gain = `payoutFlight` vers la pastille du compteur, qui tinte et sursaute
  à chaque arrivée.
- Scènes : table de blackjack habillée (rail, guirlande pointillée, plateau du croupier,
  re-layout animé des cartes avec saut), roulette avec panneau SORTI + traînée de bille +
  séparateurs dorés, poker sur écran CRT scanlines + tampon « GARDÉE », machine à sous avec
  levier animé + flou de rotation + bac à pièces, salle avec entrée en cascade des bornes et
  enseigne qui s'allume lettre par lettre.

Conventions héritées d'Overcue : toute couleur vient de `PAL`, tout texte passe par
la police bitmap (majuscules), chaque pixel est net (pas d'anticrénelage sauf les
secteurs de la roue), l'audio se débloque au premier geste utilisateur.

Équité : tous les tirages viennent de `rng.ts` (uniforme). Les animations ne mentent
jamais sur le résultat — elles le mettent en scène.

## 5. Harnais de debug

`?scene=<nom>&act=1&warp=<s>` : scène directe, `demo()` joue une action
représentative (mise + donne, mises + spin…), et la simulation avance de N secondes
avant la première frame. Utilisé pour les captures headless :

```bash
firefox --headless --profile /tmp/p --no-remote --screenshot out.png \
  --window-size=1440,810 "http://localhost:5199/?scene=roulette&act=1&warp=8"
```

Scènes disponibles : `lobby`, `blackjack`, `roulette`, `poker`, `slots`, `holdem`,
`duelLobby`, `duelHoldem`, `annexe`, `scratch`, `race`, `dice`.

Les RTP des jeux de l'annexe sont vérifiés par Monte-Carlo (script jetable compilé
en CJS depuis `game/scratch|race|dice.ts`) : grattage ≈ 0,90, pire espérance par
cheval ≤ 1, cage = 199/216 par numéro et 31/36 sur le TRIPLE.

## 6. Pistes suivantes

- Craps, bandit manchot à 5 rouleaux, vidéo poker Deuces Wild.
- Tiercé dans l'ordre aux courses (3 chevaux, grosse cote), réunions à cotes persistantes.
- Tableau des gains récents dans la salle (« untel a touché 3 500 »), faux grand livre.
- Mode plein écran + habillage mobile (les pointer events sont déjà en place).
