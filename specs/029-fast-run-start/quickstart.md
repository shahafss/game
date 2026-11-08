# Quickstart: validating 029 (Fast Run Start and Return)

## 1. Automated checks

```bash
npm run lint && npm run build && npm test
```

```bash
npm run verify:server
```

The new unit tests cover: pool growth up to the cap and `null` at the cap
([contracts/object-pool.md](contracts/object-pool.md)), `EnemyPool.freeSlots()` against the
capacity, the animation-listener drop before every RunScene stop and the deferred Return to Camp
emit with its guard ([contracts/return-to-camp.md](contracts/return-to-camp.md)), the Start Battle
loading state, and the `Access-Control-Max-Age` header
([contracts/cors-preflight.md](contracts/cors-preflight.md)).

E2E (`npm run test:e2e:ci`, see README.md#e2e-tests) must stay green: the start, resume, restart,
death, victory and surrender flows are already covered there.

## 2. Mac check (coordinator, in-app browser, T009)

1. Start the local server and the client (`npm run dev`, server per README.md#server).
2. Open `http://localhost:5173/` and wait for the lobby.
3. In the page (dev build exposes `window.__bridge__`):
   - `__bridge__.game.scene.getScene("RunScene").children.list.length` is about 1,300 (was
     12,815).
   - Timing `__bridge__.endRun()` and then `__bridge__.game.scene.start("RunScene")` gives a few
     ms each (was 414–430 ms and 125 ms).
4. Play one run through the UI to the 2-minute mark, surrender, Return to Camp, start again:
   enemies, gems and projectiles appear normally and nothing from the earlier run is left on the
   battlefield.

## 3. iPhone profile (user, Phase D)

Same method as 2026-11-07: a production build with temporary timing marks, served to the iPhone
from the Mac with a local server and a small collector; three runs of Start Battle → Surrender →
Return to Camp. Targets: SC-001 (lobby drawn ≤ 0.5 s after Return to Camp) and SC-002 (first
fight frame ≤ 0.5 s of client work after Start Battle, first start included). The marks are
removed afterwards and never committed.

If the first start's first frame is still above 0.2 s, research R5's warm-up follow-up applies.

## 4. Production check (after deploy)

In the browser's network panel on https://gem-survivor.netlify.app/, two calls to the same
endpoint within 10 minutes: only the first is preceded by an `OPTIONS` request, and its response
carries `Access-Control-Max-Age: 600`.
