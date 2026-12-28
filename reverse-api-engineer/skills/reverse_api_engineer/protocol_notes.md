# Protocol notes

- **Session binding**: many sites bind private APIs to cookies (`laravel_session`, `XSRF-TOKEN`) plus a `meta[name=csrf-token]` read from the HTML. Capture the bootstrap `GET /` first.
- **Signed payloads**: Livewire v3, GraphQL persisted queries and signed request bodies echo opaque tokens from the page. Reuse the exact captured snapshot/token; never guess it.
- **Encoded arrays**: Livewire v3 serializes PHP arrays as `[items, {"s": "arr"}]`.
- **Body loading**: some inboxes load message bodies in an iframe or separate endpoint, not the list API. Check every request with `rae_requests` before concluding.
- **Bot protection**: Cloudflare Managed Challenge (`403` + `cf-mitigated: challenge`) against datacenter IPs cannot be solved by header tweaks. Report it instead of claiming a fix.
