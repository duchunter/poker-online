# Cloudflare setup for the VNYUH poker site

Cloudflare receives traffic for both poker addresses, checks who can connect, and forwards allowed requests to one virtual private server (VPS). The VPS hosts the game.

| Address | What happens on the VPS | Live check on December 2, 2026 |
| --- | --- | --- |
| [poker.vnyuh.com](https://poker.vnyuh.com/) | Nginx, the web server, serves the game files to the browser. | HTTP 200 with the “Pip — clean poker” homepage. |
| [rooms.vnyuh.com](https://rooms.vnyuh.com/health) | Nginx forwards room requests to `pip-rooms`, running locally on port `8787`. | `/health` returned HTTP 200 with `{"ok":true,"uploaded":null}`. |

## What Cloudflare does

- **DNS and proxying.** Both names have an A record pointing to the same VPS address. The orange **Proxied** cloud means visitors connect to Cloudflare first. Nginx uses the requested name to select the website or the room service.
- **HTTPS.** An active certificate covers both names. **Full (strict)** mode also encrypts the connection from Cloudflare to the VPS and verifies the VPS certificate.
- **Access control.** A firewall rule blocks visitors to these subdomains unless their network’s public IP is on the approved list. An earlier rule grants an exception to one designated testing IP.
- **Live play.** Cloudflare allows WebSockets, which keep a connection open so the VPS can send moves to players as they happen. The health check confirms the service answered. A two-player game checks the full multiplayer flow.

## Where deployments happen

The connected account has no Pages projects or hosted Workers. The deployment files naming `playpip.io` belong to upstream Pip. This fork serves its website and runs the room code on the VPS using `workerd`, Cloudflare’s open-source runtime. For releases, service restarts, and the two-player check, see the [VPS deployment guide](./multiplayer-deploy.md).
