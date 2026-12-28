# Reverse API Engineer - AntiGem MCP plugin

Native AntiGem port of the `reverse-api-engineer` workflow ([upstream repo](https://github.com/kalil0321/reverse-api-engineer), MIT). Captures real browser traffic via CDP, exports HAR 1.2, and gives the agent a guided skill to generate and verify a typed API client - **no Python, uv, Node or CLI install on the phone**.

## One-time install (any device)

1. AntiGem → **Settings → Custom AntiGem Plugins → Repositories** → add:

   `https://github.com/Eduzex/antigem-reverse-api-engineer`

2. Install **Reverse API Engineer** from the list.
3. **MCP settings → Custom AntiGem Plugin MCP → choose Reverse API Engineer** (or call its tools through the plugin's skill via `/plu:`).

Then just say what you want from a website: "reverse engineer temp-mail.id into a typed API client".

## Tools

| Tool | Purpose |
| --- | --- |
| `rae_start` | Open/attach tab, start CDP network capture |
| `rae_status` | Active capture + saved runs |
| `rae_requests` | Filter captured requests, optionally with bodies |
| `rae_request` | Full details of one request |
| `rae_stop` | Detach and save the run |
| `rae_export` | Export HAR 1.2 (optionally to `~/rae-captures/<id>.har`) |
| `rae_clear` | Delete saved captures |

Includes the `reverse_api_engineer` skill with the full 5-step workflow and protocol notes.

## Why a plugin instead of the upstream CLI?

Upstream runs on Python 3.11+ with `uv`, `npx` and a Claude/OpenCode SDK. This plugin implements the capture + HAR + guided client-generation loop directly with AntiGem's WebView CDP APIs, so the device needs nothing else installed.
