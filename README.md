# railway-vless-node

Node web app listening on port 8080:

- `GET /` returns `ok`
- `GET /ws` (WebSocket upgrade) is a VLESS over WebSocket endpoint
- `GET /sub?token=...` returns a base64-encoded subscription with two nodes

Environment variables:

- `UUID` — VLESS UUID (required, keep private)
- `SUB_TOKEN` — token required to fetch `/sub`
- `US_HOST` / `SG_HOST` — public hosts used in the generated node links

Start: `npm start`
