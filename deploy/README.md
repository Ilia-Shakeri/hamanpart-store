# Haman Part pre-launch runbook

The default setup serves a phone-inquiry catalog and private admin. Visitors can join the newsletter with consent. Checkout, new customer registration, and manual payment approval stay closed in production. Product prices stay private until a manager enables them for individual products. The temporary VPS uses its existing isolated database. For the dedicated host, restore an approved non-demo SQLite backup and keep the original snapshot for rollback. Review sample catalog and account records before importing approved business data.

This page covers public hosting. Environment variables, backup and restore details, and the admin command are in the [runbook](../docs/RUNBOOK.md), and the exact pre-launch responses are in the [API contract](../docs/API.md). Both are in Persian.

## What the owner supplies

| Area | Needed |
| --- | --- |
| Hosting | Exact shop and admin DNS names. VPS provider, region, OS and public IP. Scoped deploy access or a host operator to run the deploy. DNS access or a DNS operator. |
| Payment | Approved gateway and merchant onboarding status for the shop domain. Secure provisioning of any merchant secret and a test account. Settlement and refund owner. |
| Shipping | Carrier and service, dispatch city or postcode, covered destinations and exceptions, handling time, and how tracking reaches buyers. Approved flat fee and optional free shipping threshold in toman, or carrier rate rules and part weights and dimensions for live quotes. |
| Store | Approved products, images and rights, SKU, price, stock and fit data. Public business identity, support phone/email/address, returns and privacy text, merchant approvals required by the chosen gateway, and first admin email. |

Keep passwords and merchant secrets on the host or in its secret store. Use sample data in a separate environment. Share no customer data in deployment logs.

## Build the release

Nothing builds the package automatically. Make it on a development machine with Node.js 22.23.0, npm and Git LFS, from a clean clone of the revision to deploy. Without Git LFS the product photos are text pointers and `npm test` fails.

```sh
git lfs pull
npm ci
npm run build
npm run typecheck:test
npm test
npm run smoke
release=$(git rev-parse --short HEAD)
tar --exclude=server/data -czf ../hamanpart-$release.tar.gz package.json server dist deploy
```

The server imports only Node built-ins, so the package needs no `node_modules` on the host. `server/data` is excluded because it holds the local demo database.

## Reference host

Use a single Linux host with systemd, a supported, patched Node.js at `/usr/bin/node` (22.23.0 or newer; the tests run on 22.23.0), local persistent disk, and Caddy. Caddy fronts both names on 80/443. Node binds to loopback only. Point the two DNS records at the host. Add AAAA records only when IPv6 on the host is ready. Caddy needs working DNS and inbound ports for certificate issuance. [Caddy HTTPS requirements](https://caddyserver.com/docs/automatic-https)

The units and Caddyfile here have not been run on a real host yet. Run `systemd-analyze verify` on the three units, and validate the Caddyfile, before starting anything. The last comment in `hamanpart.service` lists stricter limits to try there.

1. Copy the package to the host and unpack it, with `release` set to the same value as in the build. The runtime needs Node and its built-in SQLite.

```sh
sudo mkdir -p /opt/hamanpart/$release
sudo tar --no-same-owner -xzf hamanpart-$release.tar.gz -C /opt/hamanpart/$release
sudo ln -sfn /opt/hamanpart/$release /opt/hamanpart/current
```

2. Create the dedicated system user and group `hamanpart` and install [hamanpart.service](hamanpart.service) in `/etc/systemd/system/`. Copy [production.env.example](production.env.example) to `/etc/hamanpart/production.env` and set both host names. Use an absolute persistent `DB_PATH` outside the release directory. The service creates `/var/lib/hamanpart` and gives the service user access. If `DB_PATH` is anywhere else, add that folder as `ReadWritePaths=` in both service units.
3. Configure the Caddy service to read the nonsecret host values with an `EnvironmentFile` drop-in and use the supplied [Caddyfile](Caddyfile). Keep any later gateway secrets in a separate file read only by the app service. Validate the Caddyfile with the same domain values before reloading. Keep Caddy as the directly connected proxy or review trusted proxy and rate-limit behavior if the host already uses a CDN. The app compresses its own responses.
4. Reload systemd and start the app service. Run the admin command as the service user with `NODE_ENV=production` and the same `DB_PATH`. It accepts a private prompt and prints the database it used. Replace the example email.

```sh
sudo -u hamanpart env NODE_ENV=production DB_PATH=/var/lib/hamanpart/store.sqlite \
  /usr/bin/node /opt/hamanpart/current/server/admin.mjs --email operator@example.test --name 'مدیر فروشگاه'
```

5. Check the app on the host. The app answers only to its two names, so a loopback check must send one of them; without it the answer is 421.

```sh
curl -fsS -H "Host: shop.example.test" http://127.0.0.1:3001/health/ready
```

6. Start or reload Caddy. Check HTTPS, `/health/ready`, the public catalog, and the admin login on their own names. Check that the admin API is absent on the shop host. Verify a real admin can save a category, product and shipping and support settings. Check the backend port is absent from external network access.
7. Install [hamanpart-backup.service](hamanpart-backup.service) and [hamanpart-backup.timer](hamanpart-backup.timer) in `/etc/systemd/system/`, then run one backup by hand and start the daily timer:

```sh
sudo systemctl daemon-reload
sudo systemctl start hamanpart-backup.service
sudo systemctl enable --now hamanpart-backup.timer
sudo ls -l /var/lib/hamanpart/backups
```

Copies go to `/var/lib/hamanpart/backups`, readable only by the service user, and are never deleted automatically. Agree a retention period with the owner, watch the free space, and keep a protected copy off the host. Restore a backup to an isolated path and verify the prior settings and an existing order before taking payments.

If a release fails, restore the preceding release symlink and restart the service. Check database compatibility before rolling back code. Use the tested backup and rollback plan for any database changes.

## Pre-launch indexing

Keep the public shop unindexed during pre-launch. The admin host always sends `X-Robots-Tag: noindex, nofollow`, and the shop sends it while checkout is closed. The build also adds a `noindex` tag and a `robots.txt` that disallows everything, from `robots.index` in [site.json](../.figma/make/site.json). Crawlers that obey that `robots.txt` never fetch the page, so they can still list a bare address they found elsewhere. At launch, change that setting and rebuild; the admin host keeps its header.

### Private admin host

The example name is `admin.shop.example.test`. Use Caddy 2.8 or later and the supplied Caddyfile. Put `ADMIN_GATE_USER` and `ADMIN_GATE_HASH` in the protected Caddy service environment file. Use `caddy hash-password` interactively and supply the resulting hash. The extra proxy credential and the application administrator account are separate. The proxy removes its authorization header before forwarding. Validate the config before reloading.

Publish the hostname after setting its proxied DNS record and TLS. Disable CDN caching for the admin hostname and apply the provider's WAF, DDoS protection and per-client rate limits there. Confirm that the public hostname rejects admin paths, the edge gate rejects anonymous traffic, and the app still requires a separate admin sign-in. Restrict direct access to the origin on the dedicated host according to the provider's network settings. [Caddy access gate](https://caddyserver.com/docs/caddyfile/directives/basic_auth) · [ArvanCloud edge security](https://docs.arvancloud.ir/fa/cdn/security/)

## Gates before taking orders

- **Opening checkout** — There is no setting for it. Production keeps checkout closed in `server/app.mjs`, so opening it is a code change with its own tests.
- **Stock holds** — Before opening checkout, limit what one unpaid buyer can reserve. Today a single unpaid guest order can hold every unit of up to 50 products, 99 of each, for 24 hours; the only cap is 20 orders a minute per client. Choose a shorter hold or a cap on open unpaid orders.
- **Payment** — Bind the gateway transaction to the saved order and server-computed amount. Verify the return with the provider before marking paid. Test success, cancel, duplicate or delayed return, amount mismatch, settlement, and a real refund or reversal through the approved process. Confirm IRR or IRT explicitly. [Gateway setup](https://www.zarinpal.com/docs/paymentGateway/connectToGateway) · [Sandbox](https://www.zarinpal.com/docs/paymentGateway/sandBox) · [Currency](https://www.zarinpal.com/docs/paymentGateway/moreFeatures/currency)
- **Shipping** — Save the approved service, fixed fee or live rate model, delivery text, and return terms. Compare quotes for actual package weights and destinations. Check any restrictions for liquids and aerosols before accepting those parcels. Run one end-to-end shipment, including the tracking notice and a return. [Tapin service and API overview](https://tapin.ir/)
- **Catalog** — The admin panel cannot upload photos or add vehicle models. Photos are matched by SKU in `src/product-images.json`, so a new product shows a sample photo of the same kind. The five vehicle models are fixed in `server/seed.mjs`. Both need code changes for a real catalog.
- **Hosting and data** — Verify both real DNS names and TLS, privileged login and cookie isolation, service restart with persistent data, backups and restore, and outward connectivity from the target host to the chosen gateway. Check the catalog and public policies with the owner before opening sales.
- **Records** — Admin sign-ins and product or settings edits are not logged; only order status changes are kept. Decide whether that is enough.
