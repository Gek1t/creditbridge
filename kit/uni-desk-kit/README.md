# `uni-desk-kit` — Publish Any University Course Catalog on the Open Agentic Web

`uni-desk-kit` is a zero-dependency Node.js generator that turns a plain JSON course catalog (`sample_catalog.json`) into a complete, static, CORS-ready **Open Agentic Web (MVP Profile 0.3)** university transfer desk.

## What It Generates

- Static catalog portal (`index.html`, `styles.css`, zero-key equivalency checker UI)
- Deterministic syllabus & credit-conversion engine (`ECTS`, `US_SEMESTER`, `UK_CATS`, `QUARTER`, lab parity, residency locks)
- 2-agent Neuro SAN network (`registrar_desk` + `articulation_verifier`)
- Public cross-origin `bridge/bridge-actions.js` sharing `get_catalog_state` and `check_course_equivalency` with `callerOrigins: ["*"]`
- `_headers` with `Access-Control-Allow-Origin: *` and strict `sandbox-worker.js` CSP for Cloudflare Pages / Netlify / GitHub Pages

## Quickstart

```bash
node kit/uni-desk-kit/generate_desk.mjs kit/uni-desk-kit/sample_catalog.json --out ./alpen-desk
```

Then compile the `.network.json` and bridge manifest using `build_network.mjs` from `cognizant-ai-labs/agentic-web`, and deploy the generated folder to any static HTTPS host.
