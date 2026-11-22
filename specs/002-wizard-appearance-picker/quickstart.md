# Quickstart: Wizard Appearance Picker

```bash
npm run dev                         # server :3000, client :5173
```

1. Open http://localhost:5173, press **Appearance** next to your name.
2. Pick a body, hat, robe and prop (or **Randomise**); the preview updates in your colour.
3. Reload: your choice is still selected.
4. Open a second browser profile, join the same match; change your look in the waiting room and see it update
   in the other window.
5. Start the match, switch to **3D**: each wizard shows its owner's look. Open the replay after the match.

Tests:

```bash
npx vitest run packages/engine/test/look.test.ts packages/server/test/look.test.ts packages/client/test
npm run build && (PORT=3000 npm start &) && BASE=http://localhost:3000 node packages/client/e2e/look.mjs
```
