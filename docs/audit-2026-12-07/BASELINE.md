# Baseline audit, 2026-12-07

Revision `883f91c` on `main`, clean and equal to `origin/main`. Written before any application, test or configuration edit. Field-level detail for each finding (what was seen, planned fix, acceptance check, status and closure) is in [ledger.json](ledger.json) under the same ID.

## Baseline checks

| Check | Result |
| --- | --- |
| Node 22.23.0, `npm ci` | pass, 0 advisories |
| Typecheck and production build | pass |
| Backend tests | 48 of 48 |
| Frontend tests | 110 of 110 |
| `git diff --check` | pass |
| GitHub checks for `883f91c` | [Windows and Ubuntu green](https://github.com/Ilia-Shakeri/hamanpart-store/actions/runs/47816142804) |
| Browser | Chromium and WebKit at 320, 390, 768 and 1440. Firefox could not start on this machine. |

188 raw findings were checked by independent verifiers: 162 stand, 24 were duplicates, 1 was intended behaviour and 1 was refuted. No P0 or P1 stands. 32 are P2 and 130 are P3. The audit recorded 324 coverage rows.

## Initial score: 39.6 of 100 (4.0 of 10)

| Domain | Weight | Earned | Score |
| --- | --- | --- | --- |
| Storefront, customer and checkout | 15 | 3.5 of 14 | 3.8 |
| Admin roles and workflows | 10 | 4 of 11 | 3.6 |
| Persian RTL design, accessibility, responsiveness, motion | 15 | 1.5 of 12 | 1.9 |
| API, orders, inventory and database | 20 | 8 of 12 | 13.3 |
| Security, authentication and privacy | 20 | 7 of 12 | 11.7 |
| Tests and maintainability | 10 | 1 of 6 | 1.7 |
| Performance, build, CI and operations | 7 | 2.5 of 7 | 2.5 |
| Documentation and file integrity | 3 | 2 of 5 | 1.2 |

A check earns 1 when it passes, 0.5 when partly verified, 0 otherwise. The checks are fixed for later rounds and listed at the end.

## Work order

1. Order, session and login correctness: checkout recovery, order ownership, cart sync, login limits, backup privacy.
2. Server robustness and the missing regression tests.
3. Admin: expired session, number entry, stock and status conflicts, unsaved work.
4. Accessibility and design: contrast, focus, keyboard reach, arrows, type size, photos, copy, motion.
5. Build, launcher, CI and deployment sample.
6. Documentation and cleanup, then full verification and rescoring.

## Proposed removals

- `docs/full-codebase-audit-prompt.json`: the instructions for this audit, kept as documentation with outdated repository facts. Left in place until the owner agrees.
- Dead CSS rules and unused icons inside maintained source files. No other file is proposed for deletion. Release evidence, brand boards and photo provenance stay.

## Findings

### P2

- [Modal.tsx:25]: Dialog Tab trap skips summary elements, so product specs are keyboard-unreachable. Keyboard users cannot open fitment. `HP-001`
- [Storefront.tsx]: Catalog never refreshes on stock conflict, so the cart keeps calling a rejected quantity valid. Buyer loops between cart and error. `HP-002`
- [Storefront.tsx]: Browser Back with a dialog open leaves the shop instead of closing it. Phone Back exits the shop. `HP-003`
- [CommerceDialogs.tsx:102]: Uncertain order can never be dismissed after a definitive 409/400. Buyer stuck. Cannot order anything. `HP-004`
- [App.tsx:38-41]: Expired or switched session silently files the order under wrong owner. Order missing from buyer's account. `HP-005`
- [CommerceDialogs.tsx:66]: Closing checkout by any route erases every typed field. Buyer retypes the whole address. `HP-006`
- [App.tsx:24]: Two tabs overwrite each other's cart and can re-buy ordered items. Lost items or duplicate order. `HP-007`
- [CommerceDialogs.tsx:66-67]: After logout the unfinished order still shows the customer's private details. Next visitor sees phone and address. `HP-008`
- [api.ts:9]: Checkout and tracking fail on browsers the build still targets. Older phones cannot buy. `HP-009`
- [AdminPanel.tsx:363-366]: Customer's delivery note is never shown to the admin. Delivery request silently ignored. `HP-010`
- [AdminPanel.tsx:45 and :50-55]: Persian digits vanish in number fields; threshold save silently removes free shipping. Free shipping switched off silently. `HP-011`
- [AdminPanel.tsx:104-106]: Scrolling the product form over a focused price changes the price. Wrong price goes live. `HP-012`
- [AdminPanel.tsx:268]: Expired admin session never returns to login; customer data stays on screen. Admin stuck. Draft lost. `HP-013`
- [AdminPanel.tsx:268 and :290-297]: Stock conflict loops: reopening the product gives the same stale stock. Edit fails again and again. `HP-014`
- [AdminPanel.tsx:268]: Confirming payment on an auto-cancelled order shows it as still pending. Paid order looks confirmable. Isn't. `HP-015`
- [AdminPanel.tsx:318]: Order status changes are not announced and keyboard focus is lost. Screen reader hears nothing. `HP-016`
- [AdminPanel.tsx:287]: One Escape, outside click or tab switch discards unsaved form work. Typed product gone instantly. `HP-017`
- [AdminPanel.tsx:116]: First product on an empty shop: Save is dead with no reason. New owner can't add products. `HP-018`
- [server/app.mjs:297-299]: Home page returns 404 JSON unless Accept literally contains text/html. Link previews, monitors see 404. `HP-019`
- [server/backup.mjs:13-16]: Backups with customer data are written world-readable. Other host users read customers. `HP-020`
- [server/app.mjs]: Wrong passwords on the shop lock the admin out of the admin host. Admin locked out 15 minutes. `HP-021`
- [CommerceDialogs.tsx:92]: Receipt keys stay in localStorage after logout with no way to remove them. Next user reads past orders. `HP-022`
- [index.css:111]: Promo CTA is white on lime (1.26:1) and its icon is lime-on-lime. Buyer cannot read button. `HP-023`
- [index.css:139]: Portrait product photos are cropped at the bottom of catalog cards. Product cut off in card. `HP-024`
- [Storefront.tsx:115]: 19 arrow or chevron icons remain in buttons and links; directions disagree. Owner rule broken everywhere. `HP-025`
- [product-page.css:9-10]: Keyboard focus invisible on photo button, newsletter field and admin vehicle field. Keyboard user lost. `HP-026`
- [checkout.css:32]: Checkout and account inputs: 1.4:1 borders and near-invisible focus state. Fields and focus hard to see. `HP-027`
- [index.css:122]: Tablet admin products squeeze names into a 53px column. One word per line. `HP-028`
- [Storefront.tsx:128]: Pre-launch home shows an empty category heading and «۰ کالا» buttons. Launch page looks broken. `HP-029`
- [all src/*.css]: Key commerce text is set at 8 to 10px. Buyers squint. `HP-030`
- [App.tsx:11-12]: Shop held 300 ms behind the loader on every visit, even fully cached. Every shopper waits for nothing. `HP-031`
- [test/*.test.mjs]: Backend suite passes when session expiry and other guards are removed. Guard breaks. Tests stay green. `HP-032`

### P3

- [App.tsx:61]: Catalog-error banner covers receipt; its inert retry button closes the receipt instead. Tapping Retry closes the receipt. `HP-033`
- [Modal.tsx:16]: In WebKit, dialogs opened by tap or click return focus to body, not the trigger. VoiceOver users lose their place. `HP-034`
- [Storefront.tsx:86]: Focus falls to body when the control just used disappears or is disabled. Keyboard users thrown to top. `HP-035`
- [Storefront.tsx:91]: Reaching the 99-per-item cap shows an out-of-stock message. Buyer told false stock limit. `HP-036`
- [Storefront.tsx:78-85]: Search misses joined grades, joined Persian words, category names and vehicle models. Stocked parts appear missing. `HP-037`
- [Storefront.tsx:129-135]: Build year does not filter, yet results are labelled with it. Buyer trusts unchecked year fit. `HP-038`
- [App.tsx:60]: A failed account-dialog download replaces the whole shop with the crash page. Shop gone after one tap. `HP-039`
- [App.tsx:36]: A failing session check blocks the entire public catalog. Guests cannot browse products. `HP-040`
- [index.css:146]: Product title buttons are under the 24px minimum target height on phones. Hard to tap product name. `HP-041`
- [index.css:34]: At 400% zoom the sticky header takes half the screen. Little room left to read. `HP-042`
- [index.html:9]: Admin host preloads the 68 KB shop hero it never uses. Admin wastes 68 KB each load. `HP-043`
- [ui.tsx ProductVisual]: Photo fallback still claims a sample photo and prints 10W-40 on any oil. Wrong oil grade displayed. `HP-044`
- [Storefront.tsx:135]: Empty favourites list tells users to try a shorter search name. User given wrong advice. `HP-045`
- [AccountDialog.tsx:64-70]: Expired customer session shows account shell with a retry that always fails. Customer looks logged in. Nothing works. `HP-046`
- [CommerceDialogs.tsx:116]: Recovered order that was cancelled still says it was placed. Buyer waits for a cancelled order. `HP-047`
- [api.ts:6]: Tracking key with a Persian digit shows raw English browser error. Guest sees English crash text. `HP-048`
- [AccountDialog.tsx:94]: Lower-case, Persian-digit or short order numbers get 'path not found'. Right order number, wrong message. `HP-049`
- [CommerceDialogs.tsx:130]: Pasted postal code with a dash or space loses its last digit. Valid code rejected as wrong. `HP-050`
- [CartDrawer.tsx:119 stepper]: Keyboard focus drops to the page after three common button presses. Keyboard user thrown to start. `HP-051`
- [CommerceDialogs.tsx:127-135]: Server refusals of email, name or address are not tied to the field. Buyer hunts for the bad field. `HP-052`
- [CommerceDialogs.tsx:111]: Footer says 'checking…' forever after the price check failed. Buyer waits for nothing. `HP-053`
- [CommerceDialogs.tsx:102]: 'Ordering is closed' reply is treated as an unknown order result. Buyer told order may exist. `HP-054`
- [Storefront.tsx hasPendingOrder]: After reloading mid-order nothing on the page says an order is unresolved. Buyer may never learn result. `HP-055`
- [glass.css:body:has]: Toast covers the order total and hides receipt controls on phones. Price hidden before ordering. `HP-056`
- [AccountDialog.tsx:132 saved receipts]: Saved receipt keys stay after logout and cannot be removed. Shared computer exposes past orders. `HP-057`
- [CommerceDialogs.tsx:116]: 'Download receipt' gives a raw JSON file with private data. Buyer cannot read the receipt. `HP-058`
- [CartDrawer.tsx:67-76]: Fixing an over-stock cart line takes one tap per unit. Up to 89 taps to fix. `HP-059`
- [CartDrawer.tsx:117-119]: Removed product is shown in the cart as costing zero toman. Misleading free price shown. `HP-060`
- [App.tsx:59-62]: Failed-logout alert in the dialog can never appear in the real app. Logout failure easily missed. `HP-061`
- [AccountDialog.tsx:116-120]: Pre-launch login greets people 'welcome back' with no account available. Visitor tries a login that cannot exist. `HP-062`
- [AdminPanel.tsx:318 and :355]: Settings save confirmation appears off-screen. Admin can't tell it saved. `HP-063`
- [AdminPanel.tsx:111-112]: Compatible-vehicles box invites free text but accepts only five models. Unexplained rejection of real cars. `HP-064`
- [AdminPanel.tsx:37-49]: Saving settings from an old tab silently reverts newer shipping fees. Old shipping fee comes back. `HP-065`
- [glass.css:328]: Order table headings do not line up with their columns. Columns read as misaligned. `HP-066`
- [AdminPanel.tsx:306]: Switching tabs keeps the old scroll, opening mid-page. New tab opens halfway down. `HP-067`
- [AdminPanel.tsx:186]: Admin tab is not in the URL; reload returns to dashboard, Back exits. Reload loses your place. `HP-068`
- [server/app.mjs:63]: Order search misses spaced or +98 phone numbers and half-space names. Real customer not found. `HP-069`
- [server/app.mjs:117 and :264]: Duplicate SKU and category checks miss case and Arabic letters. Twin category, no undo. `HP-070`
- [AdminLogin.tsx:20]: Failed login or save drops keyboard focus to the page body. Keyboard user starts over. `HP-071`
- [AdminLogin.tsx:18]: Locked-out admin is told 'a bit later', not up to 15 minutes. Admin keeps retrying blindly. `HP-072`
- [AdminPanel.tsx:338 and :343]: Empty shop says 'no match' as if a search had failed. Misleading empty screens. `HP-073`
- [AdminPanel.tsx:328]: Low-stock count can't be traced to products; out-of-stock is mixed in. Sold-out items go unnoticed. `HP-074`
- [AdminPanel.tsx:355]: Product save error also appears under the store settings form. Error shown in wrong place. `HP-075`
- [AdminPanel.tsx:318]: Old success message stays across every tab. Stale 'saved' misleads. `HP-076`
- [server/app.mjs:235]: Every admin refresh downloads 200 subscriber phones the panel never shows. Needless phone-number exposure. `HP-077`
- [docs/API.md:44 and :33]: API doc omits half the settings and lists a store name with no effect. Docs mislead integrators. `HP-078`
- [server/admin.mjs:57 and server/store.mjs:15]: Admin command skips production DB guard: wrong database, or demo-seeded production. Admin cannot log in. Server won't start. `HP-079`
- [server/store.mjs:56]: A full disk is logged as a rollback error, hiding the cause. Operator chases the wrong error. `HP-080`
- [server/app.mjs:132]: Malformed request targets such as // return 500. Bad URL counted as outage. `HP-081`
- [server/app.mjs:46]: Catalog and account reads fail when the reservation cleanup cannot write. One stuck write closes shop. `HP-082`
- [server/app.mjs:139-145]: Readiness never reads a table, so it passes when the shop is broken. Monitor green, shop down. `HP-083`
- [server/store.mjs:19]: Two processes opening a new database race; receipt secret can be replaced. Start fails. Issued receipts break. `HP-084`
- [server/store.mjs:20-60]: Unsupported or foreign databases are modified before the version check. Wrong file gets store tables. `HP-085`
- [server/app.mjs:61-65]: Admin search misses names with Persian digits and pasted phone formats. Staff cannot find orders. `HP-086`
- [server/validation.mjs:6-11]: Recipient names can be invisible or contain direction-override characters. Order with blank recipient. `HP-087`
- [server/app.mjs writeProduct and category POST]: Duplicate SKUs and categories pass when case or Arabic letters differ. Same part listed twice. `HP-088`
- [server/admin.mjs:58-66]: admin --reset with a mistyped email creates a second admin. Extra admin account, unnoticed. `HP-089`
- [server/backup.mjs:15-21]: Backup reports success for an empty database file. Backup holds nothing. `HP-090`
- [server/store.mjs createOrder]: One unpaid guest order can reserve the entire stock for 24 hours. Shop sold out, no payment. `HP-091`
- [server/app.mjs:138-156]: HEAD on health and API routes is wrong; 405 lacks Allow. HEAD monitors misread health. `HP-092`
- [server/app.mjs:282-284]: Server errors are logged without method, path or stack. 500s cannot be traced. `HP-093`
- [vite.config.ts:38-47]: Vite dev server serves the SQLite database and backups to any local client. Whole customer database downloadable. `HP-094`
- [server/app.mjs]: Starting a production database without NODE_ENV=production opens ordering. Closed shop takes real orders. `HP-095`
- [server/app.mjs]: Signing in again leaves the previous session valid. Old session survives logout. `HP-096`
- [server/app.mjs rateLimit/clientAddress]: Full limiter table returns 503 to every new visitor; IPv6 keyed per address. New visitors get 503. `HP-097`
- [server/app.mjs]: Admin host accepts shop orders and newsletter signups in demo mode. Admin becomes the order's customer. `HP-098`
- [server/index.mjs]: Production starts with a public bind address or without proxy trust. All visitors share one limit. `HP-099`
- [server/app.mjs]: ALLOWED_ORIGINS ignores entries after a space and accepts the value null. Configured origin silently refused. `HP-100`
- [server/index.mjs signal handler]: One unfinished request delays shutdown 10 seconds and exits 1. Restart looks like a crash. `HP-101`
- [scripts/dev.mjs]: Dev launcher reports success after a crash and orphans children on hangup. Ports stay taken; crash hidden. `HP-102`
- [server/admin.mjs]: Admin command accepts --password=value and open password files, and can write the wrong database. Password leaks; admin cannot log in. `HP-103`
- [deploy/hamanpart.service]: Service unit omits standard sandbox directives and ships no backup timer. Compromise reaches more of host. `HP-104`
- [deploy/README.md]: No X-Robots-Tag; robots.txt hides the noindex tag and covers admin only by accident. Admin address can be indexed. `HP-105`
- [.gitignore]: A real production.env file would not be ignored by Git. Server secrets could be committed. `HP-106`
- [index.css:131]: Promo paragraph runs over the lime circle on phones. Text fades into circle. `HP-107`
- [Storefront.tsx:135]: Refresh, download and logout icons are arrows inside text buttons. Arrow rule half met. `HP-108`
- [index.css:31]: Global focus ring #7b9520 is under 3:1 on the tinted page backgrounds. Faint focus ring. `HP-109`
- [checkout.css:33]: Placeholders fail 4.5:1 in checkout, account and admin search. Hints hard to read. `HP-110`
- [admin.css:9]: Admin placeholders are bold 16px and read as already filled values. Owner thinks field is filled. `HP-111`
- [glass.css:322]: tabular-nums spreads Persian prices into wide letter-spaced digits. Prices look broken. `HP-112`
- [select.css:2]: Select styles load last and override the theme: square 36px sort box. Select looks unstyled, small. `HP-113`
- [index.css:133]: Phone catalog is one column: 9135px page, first product at 2151px. Endless scrolling to shop. `HP-114`
- [AdminPanel.tsx ProductForm]: Admin cancel buttons stack the X icon above the text. Button looks broken. `HP-115`
- [product-page.css:56]: Disclosure chevrons are inverted: closed shows up, open shows down. Affordance says the opposite. `HP-116`
- [ProductDetail.tsx title]: Viscosity and part codes break across lines («10W-» / «40»). Buyer misreads part code. `HP-117`
- [Storefront.tsx:114-150]: Customer copy mixes colloquial tu, polite tu and formal شما on one screen. Shop sounds careless. `HP-118`
- [AccountDialog.tsx:108-140]: Account dialog stacks six headline layers before the first field. Login sits below the fold. `HP-119`
- [Storefront.tsx:133]: Home trust strip and footer show filler and internal setup status. Shop looks unfinished. `HP-120`
- [*.css]: Text ignores the browser's font-size setting. Large-text users get nothing. `HP-121`
- [Storefront.tsx:135]: Sample disclaimers repeat up to ten times per view. Real info drowns. `HP-122`
- [ProductDetail.tsx]: Currency unit is detached from amounts in sticky bars. Price unit unclear. `HP-123`
- [CommerceDialogs.tsx:67 OrderCard]: Dates use three formats, two of them wrong for Persian. Dates look machine-made. `HP-124`
- [Storefront.tsx:135 CartButton aria-label]: Accessible names do not contain the visible label (WCAG 2.5.3). Voice control misses button. `HP-125`
- [account.css:36-37]: Password hint and text slide under the «نمایش» button. Password text overlaps button. `HP-126`
- [glass.css:77]: Full-screen backdrop blur runs behind fully opaque dialogs. Wasted GPU on phones. `HP-127`
- [Modal.tsx]: Overlay motion is uneven: backdrops snap, several closes have no exit. Dialogs pop in and out. `HP-128`
- [CommerceDialogs.tsx receipt]: Receipt's only prominent action is Close; tracking key is below the fold. Buyer loses tracking key. `HP-129`
- [AdminPanel.tsx headings and notes]: Admin repeats headings, duplicates add buttons and speaks database jargon. Owner reads noise. `HP-130`
- [glass.css @container]: Phone admin order cards waste 270px each; details button floats mid-row. Long scroll per order. `HP-131`
- [commerce-polish.css .product-card .price-row > p]: Card price sits opposite its title; heading weights and tracking disagree. Weak visual hierarchy. `HP-132`
- [index.css .filter-pills]: Pressed filters and favourites vanish in high-contrast mode. Active filter unknown. `HP-133`
- [cart.css:33]: Small-screen clipping: cart stepper at 320 and sticky account tabs. Plus button clipped. `HP-134`
- [index.css]: Five CSS layers carry dead code and repeatedly override each other. Every tweak breaks another. `HP-135`
- [motion.css:18-24]: Decorative icons and hover wiggles on nearly every button. Busy, generic look. `HP-136`
- [customer-validation.ts]: Form errors and labels are vague or inconsistent. Buyer guesses the fix. `HP-137`
- [ProductDetail.tsx:46]: Product dialog is named «جزئیات کالا» for every product. Screen reader hears nothing useful. `HP-138`
- [test/frontend/]: No regression test guards contrast, arrows, focus or overflow. Polish regresses silently. `HP-139`
- [docs/API.md:3]: API contract labelled 1.1.0 and silent on pre-launch closures and newer settings. Reader trusts wrong contract. `HP-140`
- [AGENTS.md:1-40]: AGENTS.md describes a generic Figma Make frontend, not this shop. Contributors work from wrong map. `HP-141`
- [test/frontend/*]: Frontend suite misses vehicle filter, cart saving and admin settings save. Headline features break unnoticed. `HP-142`
- [test/frontend/setup.ts:12]: Frontend tests depend on run order; mocks leak between tests. Reordered suite turns red. `HP-143`
- [tsconfig.json:24]: Test files are never type checked; enabling it gives 27 errors. Broken test types stay hidden. `HP-144`
- [test/launcher.test.mjs:30]: npm test fails on a fresh clone until a build exists. New contributor sees red. `HP-145`
- [CHANGELOG.md]: Changelog stops at 1.3.0 although seven later commits changed behaviour. Nobody knows what changed. `HP-146`
- [docs/RUNBOOK.md:5]: Docs contradict each other on public domain and Node version. Operator follows wrong page. `HP-147`
- [deploy/README.md]: Deploy guide unpacks a release package that nothing produces. Deploy stops at step one. `HP-148`
- [docs/RUNBOOK.md]: Documented benchmark overwrites 1.0.0 evidence; larger runs hit the rate limit. Old proof gets replaced. `HP-149`
- [index.css:1]: Tailwind scans docs, so editing a document changes the shipped CSS. Doc edit changes production styles. `HP-150`
- [index.css]: Shop JS exceeds its 120 kB budget; about 21 kB of CSS is dead or admin-only. Slower first load on phones. `HP-151`
- [server/app.mjs:305]: Hash-named product photos revalidate on every visit. Ten needless requests each visit. `HP-152`
- [server/app.mjs:100-104]: API JSON is never compressed and the sample proxy does not either. Bigger catalog, slower phones. `HP-153`
- [index.html:8]: Admin pages preload the 68 kB shop hero they never show. Wasted download, console warning. `HP-154`
- [package.json:24]: npm run format rewrites nearly every source file. One command, unreadable diff. `HP-155`
- [.github/workflows/checks.yml:26-28]: CI skips whitespace, dependency and started-server checks. Bad startup ships green. `HP-156`
- [scripts/dev.mjs:13]: Exporting .env.example breaks npm run dev with a port collision. Dev server will not start. `HP-157`
- [README.md]: Historical reports read as current status and many are unreachable. Reader thinks login is missing. `HP-158`
- [server/README.md]: Endpoint and env tables kept in two or three places and drifting. Fix one, others lie. `HP-159`
- [docs/full-codebase-audit-prompt.json]: Audit instruction file tracked as documentation, with stale repository facts. Clutter with wrong names. `HP-160`
- [public/products/credits.json]: Public photo credits are an unchecked copy of the bundled data. Licence credit can go stale. `HP-161`
- [.figma/make/deploy:4]: Figma deploy scripts publish the shop without its API. Published page cannot load. `HP-162`

## Acceptance checks

| ID | Check | Required | Baseline | Basis |
| --- | --- | --- | --- | --- |
| S01 | Boot, loading, API failure and retry keep the shop usable | yes | 0.5 | HP-031, HP-040, HP-039 |
| S02 | Search handles Persian, Arabic and Latin input, joined words and SKUs |  | 0.5 | HP-037 |
| S03 | Filters, fitment, favourites and empty states behave and say what they do |  | 0 | HP-038, HP-045 |
| S04 | Product dialog: stock, quantity cap, gallery and photo fallback are right | yes | 0.5 | HP-036, HP-044 |
| S05 | Cart limits, totals, persistence and two-tab behaviour are right | yes | 0 | HP-007, HP-059, HP-060 |
| S06 | Guest journey: fitment to product to cart to receipt to tracking | yes | 1 | browser pass, Chromium and WebKit |
| S07 | Stale stock or price during checkout can be corrected by the buyer | yes | 0 | HP-002 |
| S08 | Interrupted order keeps one order and always has a way out | yes | 0 | HP-004, HP-054, HP-055 |
| S09 | Order is filed under the account the buyer sees | yes | 0 | HP-005 |
| S10 | Customer register, login, history, paging, logout, expired session | yes | 0.5 | HP-046, HP-061 |
| S11 | Tracking accepts ordinary input and gives readable errors |  | 0 | HP-048, HP-049 |
| S12 | Pre-launch: commerce closed, no records created, home page truthful | yes | 0.5 | HP-029, HP-062 |
| S13 | Browser Back closes the open dialog |  | 0 | HP-003 |
| S14 | Typed checkout details survive closing the dialog |  | 0 | HP-006 |
| A01 | Login, denial and role separation on the admin host | yes | 1 | security tests, browser pass |
| A02 | Expired admin session returns to login and hides customer data | yes | 0 | HP-013 |
| A03 | Order list: search, filter, paging | yes | 0.5 | HP-069 |
| A04 | Order detail: full data, status change, conflict, announcement | yes | 0 | HP-010, HP-015, HP-016 |
| A05 | Product create and edit: Persian digits, safe numbers, stock conflict | yes | 0 | HP-011, HP-012, HP-014 |
| A06 | Categories and first run on an empty shop |  | 0 | HP-018 |
| A07 | Store settings save, reload and confirmation |  | 0.5 | HP-063, HP-065 |
| A08 | Metrics and reports match stored data | yes | 1 | SQL comparison |
| A09 | An admin change is visible in the shop after reload | yes | 1 | browser pass |
| A10 | Unsaved work is not lost silently |  | 0 | HP-017 |
| A11 | Phone and tablet admin layouts are usable |  | 0 | HP-028, HP-131 |
| D01 | Text and control contrast meet WCAG 2.2 AA | yes | 0 | HP-023, HP-027, HP-110 |
| D02 | Keyboard focus is visible everywhere | yes | 0 | HP-026, HP-109 |
| D03 | Keyboard reaches every control; dialogs trap and restore focus | yes | 0 | HP-001, HP-034, HP-051 |
| D04 | axe reports no violations on mapped surfaces | yes | 0.5 | HP-125 |
| D05 | No arrow icons in buttons; disclosure and select stay clear | yes | 0 | HP-025, HP-108 |
| D06 | Readable type: nothing under 12px, follows browser text size |  | 0 | HP-030, HP-121 |
| D07 | No overflow or clipping at 320, 390, 768, 1440, short and zoomed views | yes | 0.5 | HP-134, HP-042 |
| D08 | Product photos and cards are laid out correctly |  | 0 | HP-024, HP-132 |
| D09 | Copy is compact, truthful and in one Persian register |  | 0 | HP-118, HP-120, HP-122 |
| D10 | Digits, dates, units and Latin codes read correctly in RTL |  | 0 | HP-112, HP-117, HP-124 |
| D11 | Motion is purposeful, interruptible and equal under reduced motion |  | 0.5 | HP-128 |
| D12 | Targets are at least 24px; high-contrast mode keeps state |  | 0 | HP-041, HP-133 |
| B01 | Every endpoint keeps its documented contract and validation | yes | 1 | backend matrix |
| B02 | Server-derived prices; quote equals order; money in whole toman | yes | 1 | integration tests |
| B03 | Idempotent retry, key reuse refusal, replay after restart | yes | 1 | integration tests |
| B04 | Concurrent orders never oversell or half-commit | yes | 1 | finite concurrency run |
| B05 | Cancel and expiry return stock exactly once | yes | 1 | integration tests |
| B06 | Status machine and audit events hold | yes | 1 | integration tests |
| B07 | Search and uniqueness treat Persian, Arabic and digit forms alike |  | 0 | HP-086, HP-088 |
| B08 | Migration, unknown versions and simultaneous first start are safe | yes | 0.5 | HP-084, HP-085 |
| B09 | Backup verifies content and restores to a separate path | yes | 0.5 | HP-090 |
| B10 | Root path, HEAD and malformed targets answer predictably | yes | 0 | HP-019, HP-081, HP-092 |
| B11 | A failing write or read fails narrowly and readiness tells the truth | yes | 0 | HP-080, HP-082, HP-083 |
| B12 | Report days use Tehran time and the right statuses |  | 1 | backend matrix |
| X01 | Access matrix: guest, receipt, owner, other, admin, both hosts | yes | 1 | in-process matrix |
| X02 | Host allowlist, proxy trust and origin checks | yes | 1 | security tests |
| X03 | Password hashing, session tokens, expiry and rotation | yes | 0.5 | HP-096 |
| X04 | Login limits cannot be used across hosts to lock out staff | yes | 0 | HP-021, HP-097 |
| X05 | Headers, CSP and private caching | yes | 1 | static and security tests |
| X06 | Database and backup files are private | yes | 0 | HP-020 |
| X07 | Production refuses unsafe configuration; commerce stays closed | yes | 0.5 | HP-095, HP-099, HP-079 |
| X08 | No secrets or personal data in logs, errors or responses | yes | 1 | review and tests |
| X09 | Personal data does not outlive the session on a shared device | yes | 0 | HP-008, HP-022 |
| X10 | Dependencies carry no known advisories | yes | 1 | npm audit: 0 |
| X11 | Development server does not serve the database | yes | 0 | HP-094 |
| X12 | Static file boundary and input encoding | yes | 1 | static tests |
| T01 | Typecheck, build and both suites pass | yes | 1 | 48 + 110 |
| T02 | Removing a guard makes a backend test fail |  | 0 | HP-032 |
| T03 | Removing key frontend behaviour makes a test fail |  | 0 | HP-142 |
| T04 | Tests are typechecked and independent of order |  | 0 | HP-143, HP-144 |
| T05 | Owner design rules have a regression guard |  | 0 | HP-139 |
| T06 | Stylesheets are free of dead and contradictory layers |  | 0 | HP-135, HP-150 |
| P01 | Clean locked install and reproducible build | yes | 1 | npm ci, build |
| P02 | First useful paint is not held back |  | 0 | HP-031 |
| P03 | Stable layout, cached and compressed delivery |  | 0.5 | CLS 0; HP-152, HP-153 |
| P04 | Dev and local launchers start, report and stop correctly |  | 0 | HP-102, HP-157 |
| P05 | Graceful shutdown and health probes |  | 0 | HP-101, HP-092 |
| P06 | CI covers the local checks |  | 0.5 | HP-156 |
| P07 | Deployment sample is coherent and hardened |  | 0.5 | HP-148, HP-104 |
| O01 | Internal links and assets resolve | yes | 1 | 109 links |
| O02 | API contract matches behaviour | yes | 0 | HP-140, HP-078 |
| O03 | Runbook, README and deploy guide agree with the code | yes | 0 | HP-141, HP-147, HP-148 |
| O04 | Change record is current; history is labelled as history |  | 0 | HP-146, HP-158 |
| O05 | Every file group has a disposition | yes | 1 | coverage rows |
