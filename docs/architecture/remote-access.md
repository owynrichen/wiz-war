# Remote access to the art PC and NAS

Last reviewed: 2026-12-03

The art pipeline ([asset-pipeline.md](asset-pipeline.md)) runs on two machines at home: the art PC (Blender with
the MCP add-on, ComfyUI on the GPU) and the NAS share. The Mac drives both, at home or travelling, through
Cloudflare WARP. Nothing here is used by the game at runtime or by CI.

```mermaid
flowchart LR
  mac["Mac (WARP client)<br/>tools/artpc.mjs"]
  cf["Cloudflare Zero Trust"]
  pc["Art PC (WARP client)<br/>100.96.0.3<br/>ComfyUI :8188, Blender MCP :9876"]
  tun["cloudflared on the home LAN"]
  nas["NAS 192.168.1.245<br/>SMB Shared_Drive"]
  mac -->|"WARP-to-WARP"| cf --> pc
  cf -->|"private network route"| tun --> nas
  pc -->|"Y:/ on the LAN"| nas
```

## How it connects

- **WARP-to-WARP:** the Mac and the art PC both run the WARP client enrolled in the same Zero Trust team, with
  WARP-to-WARP enabled. The art PC gets a stable `100.96.x.x` address (`100.96.0.3`), which the Mac uses at home
  too, so one address works everywhere.
- **NAS route:** the NAS has no WARP client. A `cloudflared` tunnel on the home LAN publishes a private network
  route for the NAS address (`192.168.1.245`), so the Mac mounts `smb://owynrichen@192.168.1.245/Shared_Drive`.
  The mDNS name (`UNAS-Pro-4.local`) does not resolve away from home, so tools use the IP.
- **Split tunnel:** the WARP device profile must send `100.96.0.0/12` and the NAS address through the tunnel. If
  the profile excludes private ranges (`192.168.0.0/16`), carve the NAS `/32` out of that exclusion, otherwise
  the NAS traffic goes to whatever `192.168.1.x` network the Mac is on. `route -n get <ip>` should show a `utun`
  interface, not `en0`.
- **Firewall:** on the art PC, Windows Firewall allows inbound TCP 8188 (ComfyUI) and 9876 (Blender MCP) from the
  WARP range only; ComfyUI listens on `0.0.0.0`. Zero Trust network policies limit who can reach these ports.
  On the art PC itself Blender still uses the share as `Y:/wiz-war-art` over the LAN.

No credentials live in the repo: the SMB password stays in the macOS Keychain and WARP enrolment in the client.

## Configuration

`tools/artpc.mjs` is the one place every tool reads these addresses from:

| Export | Env var | Default |
|---|---|---|
| `COMFY_URL` | `WIZWAR_COMFY_URL` | `http://100.96.0.3:8188` |
| `BLENDER_HOST`, `BLENDER_PORT` | `WIZWAR_BLENDER_HOST` (`host[:port]`) | `100.96.0.3:9876` |
| `SHARE_URL` | `WIZWAR_SHARE_URL` | `smb://owynrichen@192.168.1.245/Shared_Drive` |
| `SHARE_MOUNT` | `WIZWAR_ART_SHARE_DEV` | `roots.dev` in `data/art/share.json` (`/Volumes/Shared_Drive`) |

An untracked `artpc.local.json` next to it (`comfyUrl`, `blenderHost`, `shareUrl`, `shareMount`) overrides the defaults
for one machine. The OpenCode Blender MCP bridge reads its own `BLENDER_MCP_HOST` from the user's OpenCode config.

`npm run art:check-pc` (`tools/check-artpc.mjs`) checks ComfyUI `/system_stats` and `/queue`, a TCP connect to
the Blender port, that the share is mounted (mounting it with `osascript` if not) and that a temp file can be
written and read back. It prints ✓/✗ per check, hints from `warp-cli status` and `route -n get`, and exits
non-zero on any failure. The skills run it before any art or GPU job.

## Travel checklist

1. Before leaving: the art PC stays on with WARP connected, ComfyUI and Blender (MCP add-on started) running, and
   sleep disabled; the home `cloudflared` tunnel is healthy in the Zero Trust dashboard.
2. On the road: `warp-cli status` shows Connected on the Mac.
3. Run `npm run art:check-pc`. All five checks should pass.
4. If a check fails, follow its hint: reconnect WARP, fix the split tunnel if a route shows `en0`, or ask someone
   at home to restart ComfyUI or Blender.
