---
title: "Xray 26.x: Reality handshake fails, port 443 not listening?"
description: "Xray 26.x upgrade: mihomo fails Reality handshakes, xray clients connect; key rotation leaves the service active with no listener on 443 — fixes for both."
date: 2026-11-28
tags: [Xray, Reality, VPS, Proxy]
authors: [cclee]
schema: FAQPage
faqs:
  - q: "Why does Xray Reality authentication fail for mihomo clients after upgrading to 26.x?"
    a: "Two gates must be fixed together: set \"minClientVer\": \"1.8.0\" explicitly in the server's realitySettings (26.7.11+ defaults to requiring clients of 26.3.27 or newer, while mihomo always reports 1.8.2), and add support-x25519mlkem768: true under reality-opts in the mihomo node. Fixing either side alone keeps the handshake failing."
  - q: "Why does xray show active but nothing is listening on port 443?"
    a: "The private key is most likely empty: the new xray x25519 output uses PrivateKey: and Password (PublicKey): fields (no space after the colon, plus a new Hash32 field), so scripts grepping the old Private key: format extract an empty string. Run xray run -test before restarting, then verify 443 with ss -ltnp."
  - q: "xray clients connect fine but mihomo fails — is the server broken?"
    a: "No. The minClientVer gate only rejects clients that report an old version, and xray clients honestly report their own current version, so they pass; mihomo always reports 1.8.2 and gets rejected. One working client proves nothing about server health."
---

After upgrading Xray on a VPS to 26.x and rotating the Reality key, every mihomo client started failing the handshake with `REALITY authentication failed` while xray clients kept working. Right after that, a key rotation left the service showing active in systemctl with nothing listening on port 443. Both symptoms trace back to two silent behavior changes in the same release.

Ran into this while maintaining my own VPS proxy gateway — neither behavior is prominently documented in the release notes, and in both cases the visible state (client auth failure, service active) had nothing to do with the actual cause (version gates, an empty private key).

## TL;DR

Each pit hides behind a silent gate; both fixes are "config + verification":

- **Handshake failures** come from two stacked version gates, and fixing either one alone changes nothing: since Xray v26.7.11, a server without an explicit `minClientVer` requires clients of 26.3.27 or newer, while mihomo always reports 1.8.2 (wontfix upstream); on top of that, mihomo's uTLS fork strips the X25519MLKEM768 key exchange, which the 26.x fingerprint filter rejects. Fix = set `"minClientVer": "1.8.0"` on the server and add `support-x25519mlkem768: true` on the client node.
- **Active but not listening** comes from the new `xray x25519` output format: fields are now `PrivateKey:` / `Password (PublicKey):` (no space after the colon, plus a new Hash32 field), so scripts grepping for the old `Private key:` extract an empty string, and the service starts happily with no usable Reality key. Fix = update the extraction, run `xray run -test` before restarting, and verify the listener with `ss -ltnp`.

## Scenario 1: Reality handshake failures? Two stacked version gates

mihomo clients fail against an Xray 26.x Reality node with `REALITY authentication failed` while xray-to-xray works fine — the server and the client each enforce an independent version gate, and fixing either alone keeps the handshake failing.

### Symptoms

Every mihomo-based client fails against the node with the same auth error:

```text
REALITY authentication failed
```

The same node works over an xray-based client, and the 204 probe passes. The node config (address, public key, shortId, fingerprint) was checked item by item — nothing mistyped.

### The detour

The working xray↔xray path sent me down the wrong road first: it "proved" the server was fine, so I suspected the client. Two single-side fixes, both dead ends:

1. Downgraded the server to 25.5.16 — no effect;
2. Set `minClientVer` explicitly on the server — still failing.

Only after both failed independently did it become clear these are two separate gates that must both pass.

### Root cause: two gates, AND-ed together

**Gate 1 (server version gate)**: since Xray v26.7.11, a server without an explicit `minClientVer` requires clients to report 26.3.27 or newer. mihomo always reports 1.8.2 in its handshake — far below the line, rejected outright, and the maintainers marked it wontfix ([MetaCubeX/mihomo#2967](https://github.com/MetaCubeX/mihomo/issues/2967)).

**Gate 2 (client fingerprint gate)**: mihomo's uTLS fork strips the X25519MLKEM768 key exchange from the ClientHello, and the 26.x fingerprint filter rejects handshakes missing that algorithm ([XTLS/Xray-core#6477](https://github.com/XTLS/Xray-core/issues/6477)).

The gates are AND-ed: the server letting a client through doesn't help if the client's key exchange is incomplete, and vice versa.

### Fix

Server config.json — relax the version gate explicitly in `realitySettings`:

```json
"realitySettings": {
  "minClientVer": "1.8.0"
}
```

Client mihomo profile — declare MLKEM key-exchange support on the node:

```yaml
proxies:
  - name: "vps-reality"
    type: vless
    server: your.server.com
    port: 443
    udp: true
    uuid: "your-uuid"
    flow: xtls-rprx-vision
    tls: true
    servername: your.server.com
    client-fingerprint: chrome
    reality-opts:
      public-key: "your-base64-public-key"
      short-id: "01"
      support-x25519mlkem768: true
```

With both sides changed, handshakes recovered (the server settled on 26.11.9). One ops discipline came out of this: rotating a Reality key is a multi-point sync — the server config plus every client profile referencing the node, four places in my case; miss one and "some clients suddenly can't connect".

### Why xray↔xray working is misleading

The version gate only rejects clients that report an old version. xray's own clients honestly report their current version and sail through; mihomo always reports 1.8.2 and gets shot. So "one client works" verifies nothing about server health — when debugging Reality auth failures, retest specifically with a mihomo-core client.

## Scenario 2: Service active but port 443 not listening? The new x25519 output format

systemctl shows active, port 443 is unreachable, and the config check reports `empty privateKey` — the new `xray x25519` changed its output format, and a script grepping the old format extracted an empty private key.

### Symptoms

After rotating the Reality key:

```text
systemctl status xray   → active (running)
ss -ltnp | grep 443     → no output (port unreachable)
config check / log      → empty privateKey
```

The process is alive; Reality is doing nothing.

### Root cause

The new `xray x25519` output looks like this:

```text
PrivateKey:xxxxxxxx
Password (PublicKey):xxxxxxxx
Hash32:xxxxxxxx
```

Two changes from the old format: the field names became `PrivateKey:` and `Password (PublicKey):` (the latter is the new public-key field name), there is no space after the colon, and a Hash32 field was added. A script written for `grep "Private key:"` matches nothing and extracts an empty string; the config accepts it, xray starts normally and reports active, but Reality has no key to work with.

### Fix

```bash
# Generate a key pair, note the new field names
xray x25519

# Extract: grep the new field names; no space after the colon, so use cut instead of awk
PRIVATE_KEY=$(xray x25519 | grep '^PrivateKey:' | cut -d: -f2-)
PUBLIC_KEY=$(xray x25519 | grep '^Password (PublicKey):' | cut -d: -f2-)

# After writing the config, test first, then restart
xray run -test -c /usr/local/etc/xray/config.json
systemctl restart xray

# "active" doesn't count — you must see the listener
ss -ltnp | grep ':443'
```

The generate → extract → `-test` → restart → `ss` verify sequence became the fixed routine afterwards: any step failing stops the rotation, and an empty private key never reaches production again.

<InfoBox variant="warning" title="Watch out">

- "Service active" does not mean "port listening", and neither means Reality is working; verify 443 with `ss -ltnp` after every restart.
- `xray run -test` is the only checkpoint that catches `empty privateKey` before startup — skipping it ships config problems straight to production.
- The client-side `support-x25519mlkem768` key is version-sensitive: an outdated mihomo core won't honor it, so upgrade the core first.
- Debugging Reality auth failures covers four checks across both sides: server minClientVer, client MLKEM key, client mihomo version, and whether the key actually synced.

</InfoBox>

## FAQ

### Why does Xray Reality authentication fail for mihomo clients after upgrading to 26.x?

Two gates must be fixed together. Set `"minClientVer": "1.8.0"` explicitly in the server's `realitySettings` — 26.7.11+ defaults to requiring clients of 26.3.27 or newer while mihomo always reports 1.8.2 — and add `support-x25519mlkem768: true` under the node's `reality-opts` on the client. Fixing either side alone keeps the handshake failing.

### Why does xray show active but nothing is listening on port 443?

The private key is most likely empty. The new `xray x25519` output uses `PrivateKey:` and `Password (PublicKey):` fields (no space after the colon, plus a new Hash32 field), so scripts grepping the old `Private key:` format extract an empty string. Run `xray run -test` after writing the config, then verify 443 with `ss -ltnp`.

### xray clients connect fine but mihomo fails — is the server broken?

No. The `minClientVer` gate only rejects clients that report an old version: xray clients honestly report their current version and pass, while mihomo always reports 1.8.2 and gets rejected. One working client proves nothing about server health.

<div className="my-8 p-6 rounded-xl border text-center">
  <p className="text-lg font-semibold mb-2">CCLEE</p>
  <p className="text-sm mb-4">Independent developer, 24 years in e-commerce, focused on grounding AI in real business scenarios.</p>
  <a href="mailto:hi@ccleeai.com" className="button button--primary button--lg">Work with me</a>
</div>
