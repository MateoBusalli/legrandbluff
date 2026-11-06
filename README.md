# LE TRIPOT — casino pixel

Casino 8-bit en pixel art, **sans argent réel** : les jetons ne valent que la gloire.
Blackjack, roulette européenne, vidéo poker et machine à sous, le tout animé,
sonorisé et persistant. Trois directives : **satisfaisant, overkill, addictif**.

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

Voir `GAME.md` pour les règles complètes, l'économie et l'architecture.
