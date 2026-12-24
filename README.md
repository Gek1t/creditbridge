# CreditBridge — Federated Cross-University Credit Transfer & Prerequisite DAG Mesh

Built for the **Open Agentic Web Challenge** (MVP Profile 0.3).

Every year, exchange and transfer students try to answer one deceptively hard question: *"If I take these courses at University A, which graduation requirements at University B do they satisfy, and which upper-level prerequisites do they unlock?"*

No centralized SaaS platform solves this cleanly because **each university independently owns and updates its own syllabi and articulation rules**, while **a student's transcript, GPA, student ID, and graduation timeline are private academic records** that should never be uploaded to third-party servers.

**CreditBridge** demonstrates why the Open Agentic Web fits this problem natively:

1. **Zero-Key Interactive Prerequisite DAG (`workbench/`)**: Students inspect a 12-course curriculum dependency graph right in the browser, toggle home transcript completions, switch preset exchange scenarios (European ECTS, UK CATS lab-gap detection, senior residency lock), stage external courses with live diff/undo (`Undo` stack), and keep personal identifiers locked in a browser-local vault.
2. **2-Agent Neuro SAN Mesh (`credit_advisor` + `petition_registrar`)**: Runs 100% in the browser on the visitor's chosen LLM provider (BYOK: Mozilla Otari, OpenRouter, OpenAI, Anthropic, Google Gemini). Irreversible petition locking is isolated on `petition_registrar`, requires an explicit browser confirmation dialog after checking `expectedVersion`, and returns private receipt codes exclusively via named `sly_data` fields (`petition_receipt_code`) so no model ever reads them.
3. **Cross-Origin University Registrar Peer (`northbridge-registrar/`)**: A separate Open Agentic Website hosted on its own origin publishing a 12-course CS/AI catalog and deterministic articulation rules (ECTS / US Semester / UK CATS / Quarter credit conversion, required syllabus topic overlap, lab parity, residency restrictions). Its `bridge/bridge-actions.js` exposes two public read actions (`get_catalog_state`, `check_course_equivalency`) to any caller (`callerOrigins: ["*"]`). After the visitor approves the Consent Card (< 140 chars, anonymized course metadata only — zero student PII), CreditBridge runs Northbridge's articulation rules in a hidden cross-origin bridge frame on the visitor's own browser and key.
4. **Reusable Open-Source Generator (`kit/uni-desk-kit/`)**: Any university department can turn a plain JSON course catalog (`sample_catalog.json`) into a conforming, CORS-ready Open Agentic Web transfer desk in one Node.js command.

---

## Live Production Deployment (Two Independent HTTPS Origins)

- **Site 1 — CreditBridge Student Workbench (GitHub Pages)**: `https://gek1t.github.io/creditbridge/`
  - Network URL: `https://gek1t.github.io/creditbridge/creditbridge_workbench`
- **Site 2 — Northbridge Institute of Technology Transfer Desk (Vercel)**: `https://northbridge-registrar.vercel.app/`
  - Network URL: `https://northbridge-registrar.vercel.app/northbridge_registrar`

---

## Repository Layout

```text
creditbridge/
  workbench/                  # Site 1: CreditBridge Student Transfer Workbench (GitHub Pages)
    index.html                # Interactive SVG Prerequisite DAG + Private Vault + #agent-app
    styles.css                # Editorial blueprint stylesheet + runtime overrides
    js/curriculum-data.js     # 12-course degree blueprint, coordinates, preset scenarios
    js/dag-engine.js          # Pure deterministic DAG unlock solver, credit math, PII redactor
    js/app.js                 # Single exported App.page shared by UI buttons and agent actions
    site.js                   # Runtime boot, custom confirmation dialog, focus-managed consent
    site-actions.js           # 6 local site actions (read, reversible write, irreversible + sly_data)
    creditbridge_workbench.hocon / .network.json
    agent-manifest.json / links.json / agent-mcp.json / .well-known/
    bridge/                   # action-bridge.html, agent-manifest.json, bridge-actions.js
    runtime/                  # Unchanged official Open Agentic Web browser runtime
    tests/workbench.test.mjs  # Node 24 unit tests
  northbridge-registrar/      # Site 2: Independent University Transfer Desk (2nd HTTPS origin)
    index.html / styles.css
    js/catalog-data.js        # 12 articulated CS/AI courses + conversion & residency policies
    js/equivalency-engine.js  # Deterministic syllabus synonym & credit articulation engine
    js/app.js / site.js / site-actions.js
    northbridge_registrar.hocon / .network.json
    agent-manifest.json / links.json / agent-mcp.json / .well-known/
    bridge/                   # Shares get_catalog_state & check_course_equivalency with "*"
    runtime/                  # Unchanged official Open Agentic Web browser runtime
    _headers / vercel.json    # CORS + sandbox-worker CSP headers
    tests/registrar.test.mjs  # Node 24 unit tests
  kit/uni-desk-kit/           # Reusable generator: catalog.json -> OAW University Transfer Desk
  scripts/build_all.mjs       # Multi-origin builder wrapping official build_network.mjs
```

---

## Running Locally (Two Linked Origins)

Requires **Node.js 22+** (no `npm install` needed). Serve the two sites on two distinct local hostnames (`127.0.0.1` and `localhost`) so the runtime's local key cookie stays isolated per origin:

```bash
# Terminal 1 — Site 1: CreditBridge Student Workbench
node ../agentic-web-spec/skills/agentify-website/scripts/serve_site.mjs ./workbench --port 8080 --open-as 127.0.0.1

# Terminal 2 — Site 2: Northbridge Institute of Technology Registrar
node ../agentic-web-spec/skills/agentify-website/scripts/serve_site.mjs ./northbridge-registrar --port 8081 --open-as localhost
```

Open `http://127.0.0.1:8080/` to interact with the Prerequisite DAG immediately with **zero API key**. To run the live 2-agent Neuro SAN mesh and cross-origin peer calls, open **AI model settings**, paste a low-spend API key (Otari, OpenRouter, OpenAI, Anthropic, or Gemini) or use **Connect with Otari / OpenRouter**, and click **Save and start**. When done testing locally, delete the saved setup under **Advanced settings** and close the tab.

> **Privacy note**: Messages typed into the chat and non-private blueprint state are sent only to the LLM provider you select. Personal vault fields (name, student ID, GPA, private notes) are excluded from agent state, public bridge actions, and outbound peer requests.

---

## Linked Sites & Cross-Origin Trust Model

- **Workbench Network URL**: `<workbench-origin>/creditbridge_workbench` (exposes public read-only `get_transfer_state` blueprint schema only via `bridge/bridge-actions.js` with `callerOrigins: ["*"]`; never exposes visitor transcripts or petitions).
- **Northbridge Registrar Network URL**: `<northbridge-origin>/northbridge_registrar` (exposes public read-only `get_catalog_state` and `check_course_equivalency` via `bridge/bridge-actions.js` with `callerOrigins: ["*"]`).
- **Consent & Key Isolation**: Before CreditBridge contacts Northbridge, the browser displays a Consent Card showing the target host and the first 140 characters of the anonymized request. Clicking **Always allow** skips subsequent cards for that host until page reload. Northbridge's network executes inside the visitor's browser using the visitor's chosen LLM router and key; Northbridge never receives the visitor's API key.

---

## Verification & Stage 1 Conformance

```bash
# Build & verify both networks with zero warnings
node scripts/build_all.mjs --check

# Run unit tests on both sites
node --test "northbridge-registrar/tests/*.test.mjs"
node --test "workbench/tests/*.test.mjs"

# Verify cross-origin partner discovery
node ../agentic-web-spec/skills/agentify-website/scripts/check_partner.mjs http://localhost:8081/northbridge_registrar --origin http://127.0.0.1:8080

# Run official Stage 1 judge conformance suite against both sites
node ../agentic-web-spec/conformance/check_site.mjs http://127.0.0.1:8080/ --local-site --scripted-only
node ../agentic-web-spec/conformance/check_site.mjs http://localhost:8081/ --local-site --scripted-only
```

---

## Building for Production HTTPS Origins

```bash
node scripts/build_all.mjs --partner-origin https://<your-northbridge-host>
```

Deploy `workbench/` (e.g., GitHub Pages) and `northbridge-registrar/` (e.g., Cloudflare Pages / Vercel / Netlify using the generated `_headers` or `vercel.json`) over HTTPS.

## Disclaimer

All university names, course catalogs, student profiles, and transfer advisories in this repository are **synthetic demonstration data** created for the Open Agentic Web Challenge and do not represent legally binding institutional transfer decisions.

## License

MIT License — see [LICENSE](LICENSE).
