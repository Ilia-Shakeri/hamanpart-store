# Haman Part pre-launch runbook

The production build serves the catalog and private admin. Checkout, new customer registration, newsletter signups, and manual payment approval stay closed in production until a gateway is connected and tested. The local demo keeps its sample checkout. Production starts with a separate, empty SQLite database.

## What the owner supplies

| Area | Needed |
| --- | --- |
| Hosting | Exact shop and admin DNS names. VPS provider, region, OS and public IP. Scoped deploy access or a host operator to run the deploy. DNS access or a DNS operator. |
| Payment | Approved gateway and merchant onboarding status for the shop domain. Secure provisioning of any merchant secret and a test account. Settlement and refund owner. |
| Shipping | Carrier and service, dispatch city or postcode, covered destinations and exceptions, handling time, and how tracking reaches buyers. Approved flat fee and optional free shipping threshold in toman, or carrier rate rules and part weights and dimensions for live quotes. |
| Store | Approved products, images and rights, SKU, price, stock and fit data. Public business identity, support phone/email/address, returns and privacy text, merchant approvals required by the chosen gateway, and first admin email. |

Keep passwords and merchant secrets on the host or in its secret store. Use sample data in a separate environment. Share no customer data in deployment logs.

## Reference host

Use a single Linux host with systemd, a supported patched Node.js 22 at `/usr/bin/node` (at least 22.23.0), local persistent disk, and Caddy. Caddy fronts both names on 80/443. Node binds to loopback only. Point the two DNS records at the host. Add AAAA records only when IPv6 on the host is ready. Caddy needs working DNS and inbound ports for certificate issuance. [Caddy HTTPS requirements](https://caddyserver.com/docs/automatic-https)

1. Unpack the release under a versioned directory in `/opt/hamanpart`. Point `/opt/hamanpart/current` to that release. The package already contains `dist`. The runtime needs Node and its built-in SQLite.
2. Create the dedicated system user and group `hamanpart` and install `hamanpart.service` in `/etc/systemd/system/`. Copy `production.env.example` to `/etc/hamanpart/production.env` and set both host names. Use an absolute persistent `DB_PATH` outside the release directory. The service creates `/var/lib/hamanpart` and gives the service user access.
3. Configure the Caddy service to read the nonsecret host values with an `EnvironmentFile` drop-in and use the supplied Caddyfile. Keep any later gateway secrets in a separate file read only by the app service. Validate the Caddyfile with the same domain values before reloading. Keep Caddy as the directly connected proxy or review trusted proxy and rate-limit behavior if the host already uses a CDN.
4. Reload systemd and start the app service. Run the existing admin command as the service user with `NODE_ENV=production` and the same `DB_PATH`. It accepts a private prompt. Replace the example email.

```sh
sudo -u hamanpart env NODE_ENV=production DB_PATH=/var/lib/hamanpart/store.sqlite \
  /usr/bin/node /opt/hamanpart/current/server/admin.mjs --email operator@example.test --name 'مدیر فروشگاه'
```

5. Start or reload Caddy. Check HTTPS, `/health/ready`, the public catalog, and the admin login on their own names. Check that the admin API is absent on the shop host. Verify a real admin can save a category, product and shipping and support settings. Check the backend port is absent from external network access.
6. Schedule `node server/backup.mjs` with the production `DB_PATH` and a fresh destination path. Keep a protected copy off the host. Restore a backup to an isolated path and verify the prior settings and an existing order before taking payments.

If a release fails, restore the preceding release symlink and restart the service. Check database compatibility before rolling back code. Use the tested backup and rollback plan for any database changes. Keep the public shop unindexed during pre-launch.

## Gates before taking orders

- **Payment** — Bind the gateway transaction to the saved order and server-computed amount. Verify the return with the provider before marking paid. Test success, cancel, duplicate or delayed return, amount mismatch, settlement, and a real refund or reversal through the approved process. Confirm IRR or IRT explicitly. [Gateway setup](https://www.zarinpal.com/docs/paymentGateway/connectToGateway) · [Sandbox](https://www.zarinpal.com/docs/paymentGateway/sandBox) · [Currency](https://www.zarinpal.com/docs/paymentGateway/moreFeatures/currency)
- **Shipping** — Save the approved service, fixed fee or live rate model, delivery text, and return terms. Compare quotes for actual package weights and destinations. Check any restrictions for liquids and aerosols before accepting those parcels. Run one end-to-end shipment, including the tracking notice and a return. [Tapin service and API overview](https://tapin.ir/)
- **Hosting and data** — Verify both real DNS names and TLS, privileged login and cookie isolation, service restart with persistent data, backups and restore, and outward connectivity from the target host to the chosen gateway. Check the catalog and public policies with the owner before opening sales.
