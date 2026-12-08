# Card Games

Classic card games on a green felt table, in one web app: Texas Hold'em, Teen Patti, Blackjack, Indian Rummy (13-card),
Least Count, Crazy Eights, Hearts, Spades, Klondike Solitaire, Bluff and Go Fish.

Play against bots (easy / normal / hard), pass and play on one device, or online with friends peer-to-peer
(room code or invite link, with chat and voice). Installable as an app (PWA) and works offline after the first visit.

Built with Vite + TypeScript, Canvas 2D, Web Audio and PeerJS.

## Run locally

```bash
npm install
npm run dev      # dev server (also on your LAN, for phones)
npm test         # unit tests (Vitest)
npm run build    # type-check + static build into dist/
```

Deploys to GitHub Pages from `main` via `.github/workflows/deploy.yml`.
