// Multi-origin builder for CreditBridge Workbench + Northbridge Registrar Desk.
// Uses the official Open Agentic Web build_network.mjs to generate .network.json,
// agent-mcp.json, .well-known/ discovery files, and bridge/action-bridge.html.
//
// Usage:
//   node scripts/build_all.mjs --check
//   node scripts/build_all.mjs --partner-origin http://localhost:8081
//   node scripts/build_all.mjs --partner-origin https://northbridge-registrar.pages.dev

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const SPEC_BUILDER = path.resolve(ROOT, "../agentic-web-spec/skills/agentify-website/scripts/build_network.mjs");

function parseArgs(argv) {
  let checkOnly = false;
  let partnerOrigin = null;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--check") {
      checkOnly = true;
    } else if (argv[i] === "--partner-origin" && argv[i + 1]) {
      partnerOrigin = argv[i + 1].replace(/\/+$/, "");
      i += 1;
    }
  }
  return { checkOnly, partnerOrigin };
}

function writeStaticHeaders(siteDir, networkName) {
  const publicFiles = [
    "/agent-manifest.json",
    `/${networkName}.network.json`,
    "/links.json",
    "/agent-mcp.json",
    "/.well-known/nsdeploy.json",
    "/.well-known/nsdeploy-agent.json",
  ];
  const headersTxt =
    publicFiles.map((f) => `${f}\n  Access-Control-Allow-Origin: *\n`).join("") +
    "/runtime/sandbox-worker.js\n" +
    "  Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'\n";
  writeFileSync(path.join(siteDir, "_headers"), headersTxt, "utf8");

  const vercelJson = {
    headers: [
      ...publicFiles.map((source) => ({
        source,
        headers: [{ key: "Access-Control-Allow-Origin", value: "*" }],
      })),
      {
        source: "/runtime/sandbox-worker.js",
        headers: [
          {
            key: "Content-Security-Policy",
            value: "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'",
          },
        ],
      },
    ],
  };
  writeFileSync(path.join(siteDir, "vercel.json"), JSON.stringify(vercelJson, null, 2) + "\n", "utf8");
}

function rewritePartnerOrigin(workbenchDir, newOrigin) {
  const manifestPath = path.join(workbenchDir, "agent-manifest.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const oldOrigin = manifest.allowed_peers?.[0];
  if (!oldOrigin || oldOrigin === newOrigin) {
    return;
  }
  const filesToUpdate = [
    "agent-manifest.json",
    "creditbridge_workbench.hocon",
    "index.html",
    "js/curriculum-data.js",
  ];
  for (const rel of filesToUpdate) {
    const abs = path.join(workbenchDir, rel);
    const prev = readFileSync(abs, "utf8");
    const next = prev.replaceAll(oldOrigin, newOrigin);
    writeFileSync(abs, next, "utf8");
  }
  console.log(`Updated CreditBridge partner origin: ${oldOrigin} -> ${newOrigin}`);
}

const { checkOnly, partnerOrigin } = parseArgs(process.argv.slice(2));
if (!existsSync(SPEC_BUILDER)) {
  console.error(`Missing official build_network.mjs at ${SPEC_BUILDER}`);
  process.exit(2);
}

const workbenchDir = path.join(ROOT, "workbench");
const registrarDir = path.join(ROOT, "northbridge-registrar");

if (partnerOrigin && !checkOnly) {
  rewritePartnerOrigin(workbenchDir, partnerOrigin);
}

const sites = [
  { dir: registrarDir, hocon: "northbridge_registrar.hocon", network: "northbridge_registrar" },
  { dir: workbenchDir, hocon: "creditbridge_workbench.hocon", network: "creditbridge_workbench" },
];

for (const site of sites) {
  console.log(`\n=== ${checkOnly ? "Checking" : "Building"} ${site.network} ===`);
  const args = [
    SPEC_BUILDER,
    path.join(site.dir, site.hocon),
    "--manifest",
    path.join(site.dir, "agent-manifest.json"),
  ];
  if (checkOnly) {
    args.push("--check");
  }
  execFileSync(process.execPath, args, { stdio: "inherit" });
  if (!checkOnly) {
    writeStaticHeaders(site.dir, site.network);
  }
}

console.log("\nAll CreditBridge sites processed cleanly.");
