# LE GRAND BLUFF — casino pixel

Casino 8-bit en pixel art, **sans argent réel** : les jetons ne valent que la gloire.
Blackjack, roulette européenne, Texas hold'em contre le patron (et en duel en ligne),
vidéo poker et machine à sous — animé, sonorisé, persistant.
Trois directives : **satisfaisant, overkill, addictif**.

## Lancer

```bash
npm install
npm run dev        # http://localhost:5199
```

```bash
npm run build      # typecheck + bundle dans dist/
npm run preview    # sert dist/
```

Aucun asset externe : la police est une bitmap dessinée en code, tous les sons
sont synthétisés en Web Audio, tous les sprites sont procéduraux. Le bundle
complet fait ~74 ko.

## Contrôles

- **Souris** : tout se joue au clic. Clic droit = reprendre un jeton posé.
- **Échap** : retour à la salle. **Espace** : action principale (distribuer, tourner…).
- Blackjack : **T** tirer, **R** rester, **D** doubler, **S** séparer.
- Poker : **1-5** garder une carte.
- **1-4** dans la salle : accès direct aux jeux.

## Harnais de debug

`?scene=blackjack&act=1&warp=2` — scène directe, action représentative jouée,
simulation avancée de N secondes avant la première frame (pratique pour les
captures d'écran headless).

## Duel en ligne

Le hold'em se joue aussi contre un ami : bouton **DUEL EN LIGNE** sur la table.
L'un crée un salon et dicte son code à 4 lettres, l'autre le tape. L'hôte fait la
banque (hôte-autoritaire), chacun joue **ses propres jetons**.

Le relais (`server/relay.ts`, Deno Deploy, gratuit) ne connaît rien au jeu : il met
deux joueurs en relation puis recopie les messages. En local :
`deno run --allow-net server/relay.ts` puis ouvrir le jeu avec `?relay=ws://localhost:8000`.

## Déploiement

Chaque push sur `main` construit et publie sur **GitHub Pages**
(`.github/workflows/deploy.yml`). Une fois, dans les réglages du dépôt :
Settings → Pages → Source = « GitHub Actions ».

Voir `GAME.md` pour les règles complètes, l'économie et l'architecture.

## Licence

Copyright (c) 2026 Matéo Busalli.

Code distribué sous licence **GNU AGPL-3.0-or-later** (voir `LICENSE`).
Toute réutilisation, y compris servie sur le réseau, doit rouvrir son code source.
