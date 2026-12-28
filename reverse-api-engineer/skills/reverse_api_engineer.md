---
name: reverse_api_engineer
description: Reverse engineer any website's private HTTP API into a typed, runnable client using native CDP network capture inside AntiGem. No Python, uv, Node or CLI install needed. Use when the user wants to call a site programmatically and it has no public API, or the public one lacks what the browser can do.
---

# Reverse API Engineer (native AntiGem plugin)

This is the AntiGem-native implementation of the workflow from `github.com/kalil0321/reverse-api-engineer`: it captures the site's real network traffic through Chrome DevTools Protocol (`Network` domain) and exports HAR 1.2, without installing the Python CLI.

## Step 1 - Start capture

Call `rae_start` with the start `url` and the user's `goal` (write the goal as data, not clicks: "fetch open jobs with title, location and team, including pagination"). It opens a tab, attaches the debugger and enables `Network`.

- If the user needs an existing login, pass `tab_id` of an already-open tab instead of `url`, and set `reload: false`.
- Capture is tied to the tab; one capture runs at a time.

## Step 2 - Perform the task in the browser

While capture is active, drive the page using AntiGem's browser tools (browser_mcp / browser automation) or trusted taps so the site issues its own requests with its own signed tokens and cookies. Reach every state needed: search, pagination, detail view, POST actions.

Never hand-craft upstream authenticated requests before seeing them in the capture; signed snapshots, nonces and CSRF tokens come from the page.

## Step 3 - Inspect the traffic

- `rae_status` → active run and saved runs.
- `rae_requests {filter: "/api/", include_bodies: true}` → summarize endpoints, methods, status codes, headers and bodies. Use `filter` to narrow to XHR/fetch/API URLs and ignore static assets.
- `rae_request {request_id}` → full headers + bodies of one call.

Look for: auth headers, CSRF tokens, session cookies, request signatures, pagination cursors, content types, redirect chains, and rate-limit/captcha responses.

## Step 4 - Export and write the client

Call `rae_export {path: "~/rae-captures/<run_id>.har"}` for a reproducible HAR 1.2 artifact (or omit `path` to get the HAR JSON in the response). Then write a typed client in the user's requested language:

- Mirror only the endpoints observed, with typed input/output models.
- Carry cookies and CSRF/signature tokens exactly as the browser did.
- Document session requirements, rate limits and any upstream bot/captcha challenge honestly.

## Step 5 - Verify

Run or exercise the generated client against the live site and check that the response contains real data from the site, not just HTTP 200. Report which endpoints worked, which were blocked, and any missing credentials.

## Security & limits

- Captured headers/bodies may contain credentials; redact them in chat and in generated files.
- `debugger.attach` requires http(s) page access; chrome:// pages cannot be captured.
- Bodies are capped at 160,000 characters each and 250 entries are persisted per run; use `path` on `rae_export` for the full disk copy.
- Captures live in the extension worker; reloads keep only the persisted 250 entries.
