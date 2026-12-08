# Haman Part

Persian, right-to-left auto-parts shop: React 19, Vite 8 and Tailwind CSS v4 in front of a Node HTTP server with built-in SQLite. The server has no runtime dependencies.

## Commands

Node 22.23.0 and npm (`package-lock.json`); do not use pnpm or another package manager. Commands use `npm.cmd` on Windows.

- `npm run dev`: API on 3001, site on 8443 (`PORT` changes the site port; inside Figma Make the preview is already running)
- `npm run build`, then `npm start`: built site and API on 3001
- `npm run typecheck`, `npm run typecheck:test`, `npm test`, `npm run smoke` (after a build)

Do not run `npm run format`: oxfmt is not adopted and rewrites nearly every file.

## Hosts and data

The shop answers on `127.0.0.1` and the admin on `localhost`, same port. Any other host gets 421. The server decides roles by host and stored session, so keep that check in `server/`.

The default database is `server/data/store.sqlite`. Set `DB_PATH` to a temporary file for experiments; tests already use temporary databases. Keep the `autokala` cookie and browser-storage names and the `AK-` order prefix: live sessions and carts depend on the names.

## Structure

- `src/`: `App.tsx` picks shop or admin; `Storefront.tsx`, `CommerceDialogs.tsx` and `AccountDialog.tsx` are the shop; `AdminPanel.tsx`, `admin-forms.tsx` and `admin-order.tsx` the admin; `Modal.tsx` and `dialog-history.ts` all dialogs; `api.ts` requests; `ui.tsx` icons and prices
- `server/`: see `server/README.md`
- `test/*.test.mjs`: server and scripts; `test/frontend/`: components
- `docs/README.md`: index of current guides and history. Dated evidence and release files under `docs/` are records; do not edit them.
- `deploy/README.md`: real deployment. The `.figma/make` deploy scripts upload a static preview without the API.

When behaviour changes, update `docs/API.md` (contract) or `docs/RUNBOOK.md` (running it) and `CHANGELOG.md`.

## Interface rules

- Formal Persian (شما), short and truthful; Persian digits and تومان. No invented claims, reviews or delivery promises.
- No arrow icons in buttons or links.
- Text in `rem`, at least 0.75rem. `test/frontend/design-rules.test.ts` checks this and the arrows.
- Wrap Persian text that contains Latin codes in `Mixed`.
- Keep keyboard focus visible and respect reduced motion.

## Styling

Tailwind v4 runs through `@tailwindcss/vite`; there is no Tailwind or PostCSS config file. `src/index.css` imports Tailwind, holds the colour and type tokens, and scans only `src/`. Keep CSS `@import` statements first.

Tailwind emits utility classes in `@layer utilities`, and CSS outside any cascade layer overrides every layer regardless of specificity. Put global element styles, such as resets and defaults for `body`, headings, `button`, or `input`, inside `@layer base { ... }` so utility classes on those elements still apply. Preflight already applies `box-sizing: border-box`, removes default margins, and sets `font: inherit` on form controls, so do not repeat those rules.
