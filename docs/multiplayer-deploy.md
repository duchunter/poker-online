# Deploy multiplayer to the VNYUH VPS

Both Cloudflare-proxied hostnames point to `209.38.85.44`. On that server, `pip-web` serves the static game at `poker.vnyuh.com` and proxies HTTPS and WebSockets for `rooms.vnyuh.com` to `pip-rooms` at `127.0.0.1:8787`. Room data lives in `/var/lib/pip-rooms`. Keep that directory and the namespace keys in `/srv/pip-rooms/config.capnp` across releases.

## GitHub Actions

### One-time setup

In the repository’s `poker-vps` environment, allow deployments from `test`. On the setup Mac, run each command below and paste its clipboard contents into the matching GitHub environment secret.

| Environment secret | Copy its value |
| --- | --- |
| `POKER_DEPLOY_KEY` | `pbcopy < ~/.ssh/id_ed25519_poker_actions` |
| `POKER_KNOWN_HOSTS` | `pbcopy < ~/.ssh/poker_actions_known_hosts` |

The deploy-only key is restricted to the receiver’s `check` and `deploy <commit SHA>` commands. Verify access from the setup Mac:

```bash
ssh -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes \
  -o UserKnownHostsFile=~/.ssh/poker_actions_known_hosts \
  -i ~/.ssh/id_ed25519_poker_actions pip-deploy@209.38.85.44 check
```

When changing [the receiver](../scripts/deploy-vps.py), install the reviewed file at `/usr/local/sbin/pip-deploy` as root with mode `0755`.

### Deploy on push

1. Commit the [workflow](../.github/workflows/deploy-vps.yml) and receiver with the first release. Push to `test` to trigger **Deploy poker VPS**.
2. GitHub runs `pnpm install --frozen-lockfile` and `pnpm test:all`, including formatting, types, lint, AVA, knip, and the dependency audit. The full suite passed at `ae78be8` with 1,494 AVA tests. Every push must pass the suite before the guest website and room server are built.
3. The deploy job publishes the website, room bundle, and locked Linux workerd binary. The receiver checks room health and the public website’s build ID. Look for `Live: <commit SHA>` in the [workflow run](https://github.com/duchunter/poker-online/actions/workflows/deploy-vps.yml). If activation fails, the receiver restores the previous runtime, bundle, and web root.

## Manual deployment

### 1. Stage the release

Connect with `ssh -i ~/.ssh/id_ed25519_poker root@209.38.85.44`. Run the following on the VPS. The separate worktree preserves local edits in the server checkout.

```bash
set -e
cd /root/poker/poker-online
git fetch origin test
stage=$(mktemp -d /var/tmp/pip-deploy.XXXXXX)
git worktree add --detach "$stage/src" FETCH_HEAD
cd "$stage/src"
release=$(git rev-parse --short HEAD)
pnpm install --frozen-lockfile
```

Run the full check suite before bundling the rooms server and building the guest website.

```bash
pnpm test:all
pnpm exec wrangler deploy --dry-run -c rooms/wrangler.jsonc --outdir "$stage/rooms"
NEXT_PUBLIC_GUEST_ROOMS=1 NEXT_PUBLIC_ROOMS_URL=https://rooms.vnyuh.com pnpm build
```

Keep `--dry-run` for this VPS deployment. It produces the local `index.js` bundle. The Wrangler config’s cloud deployment target belongs to `playpip.io`.

### 2. Publish the rooms and website

The installed room config uses `GUEST_ROOMS=1`, `ALLOWED_ORIGINS=https://poker.vnyuh.com`, and `PUBLIC_URL=https://rooms.vnyuh.com`. The commands below use the existing systemd units and TLS configuration. Restarting `pip-rooms` briefly disconnects active sockets.

```bash
web=/etc/pip-web/nginx.conf
rooms=/srv/pip-rooms
dest=/srv/pip/releases/$release
previous=$(awk '$1 == "root" {sub(/;$/, "", $2); print $2}' "$web")
test -d "$previous/_next/static" && test ! -e "$dest" || exit 1
cp -a out "$dest"
cp -an "$previous/_next/static/." "$dest/_next/static/"
cp -p "$web" "$stage/nginx.previous"
cp -p "$rooms/index.js" "$rooms/workerd" "$stage/"
install -m 755 node_modules/.pnpm/@cloudflare+workerd-linux-64@*/node_modules/@cloudflare/workerd-linux-64/bin/workerd "$rooms/workerd.next"
install -m 644 "$stage/rooms/index.js" "$rooms/index.next.js"
mv "$rooms/workerd.next" "$rooms/workerd"
mv "$rooms/index.next.js" "$rooms/index.js"
systemctl restart pip-rooms
curl -fsS --retry 5 --retry-connrefused http://127.0.0.1:8787/health
sed -i "s|root $previous;|root $dest;|" "$web"
systemctl reload pip-web
```

### 3. Verify or roll back

```bash
curl -fsi -H 'Origin: https://poker.vnyuh.com' https://rooms.vnyuh.com/health
curl -fsS "https://poker.vnyuh.com/sw.js?release=$release" | grep -F "pip-$release"
```

Expect HTTP 200, `"ok":true`, and `Access-Control-Allow-Origin: https://poker.vnyuh.com`. Open the [multiplayer page](https://poker.vnyuh.com/game/multiplayer), create a player, and choose **Create a room → Just for fun → Open the room**. Open the invite in a private window, create a second player, and choose **Join**. Verify both names appear, then select **Deal** and check that both players receive cards.

For rollback, restore `$stage/nginx.previous` to `/etc/pip-web/nginx.conf` and reload `pip-web`. Restore the saved `$stage/index.js` and `$stage/workerd` to `/srv/pip-rooms/` while `pip-rooms` is stopped, then start it and repeat the health check.
