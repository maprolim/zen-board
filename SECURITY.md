# Security

## Reporting a vulnerability

Please report it privately through GitHub: **Security → Report a vulnerability** on this repository
(<https://github.com/maprolim/zen-board/security/advisories/new>). Do not open a public issue. You should get an
answer within a week.

## What to know

- **The TV's token.** Each linked TV gets its own Home Assistant user: in the "Users" group (not admin), allowed from
  the local network only, with no password. The TV holds a long-lived token for that user, stored in Tizen's Key
  Manager. With it, the TV (or whoever copies the token) can do what a non-admin user can: read states and call
  services, including on entities that are not on the TV's dashboard. **Unlinking** the TV in the Zen Board tab
  deletes the user and revokes the token at once; removing the integration unlinks every TV.
- **Pairing is LAN-only.** The two pairing endpoints answer `403` to requests that are not from a local address or
  that come through Nabu Casa's remote access. A code only links a TV when an admin types it in the tab; codes expire
  after 10 minutes, and 5 wrong codes lock linking for 1 minute. Details: [docs/link-protocol.md](docs/link-protocol.md#security).
- **Plain HTTP.** The TV talks to Home Assistant over the same HTTP as your browser; with local HTTPS it uses HTTPS.
- **Installer add-on.** Your Samsung certificates and their private keys are kept in the add-on's storage and in its
  backups; `.p12` exports hold the keys too. Treat them as secrets. Your Samsung password is only typed on Samsung's
  page; the add-on uses the short-lived token it gets for two certificate requests and does not keep it. Only Home
  Assistant and Ingress reach the add-on's API; the LAN only reaches the one-time sign-in relay.
