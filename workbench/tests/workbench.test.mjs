// Node 24 unit tests for CreditBridge Workbench (DAG solver, undo stack, PII firewall, sly_data, actions).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { buildAnonymizedPeerPreview, solveCurriculumGraph } from "../js/dag-engine.js";
import { App, CreditBridgePage } from "../js/app.js";
import { AssistantMount } from "../site.js";
import { registerActions as registerSiteActions } from "../site-actions.js";
import { registerActions as registerBridgeActions } from "../bridge/bridge-actions.js";

const SITE_DIR = path.resolve(import.meta.dirname, "..");

test("DAG solver computes prerequisite unlocks, lab gaps, and residency locks deterministically", () => {
  const page = new CreditBridgePage(null);
  const initial = page.evaluatePlan();
  assert.equal(initial.ok, true);
  // Default ECTS exchange stages CS 201 + CS 210 verified -> unlocks CS 310, CS 320, CS 330, AI 340
  assert.equal(initial.auditSummary.transferCredits, 8);
  assert.equal(initial.auditSummary.verifiedTransferCount, 2);
  assert.deepEqual(initial.auditSummary.unlockedNextCourses.sort(), ["AI 340", "CS 310", "CS 320", "CS 330"]);

  // UK lab gap scenario flags CS 310 as conditional so CS 420 remains locked
  page.loadScenario("uk-lab-gap");
  const uk = page.evaluatePlan();
  const cs310 = uk.evaluations.find((e) => e.targetCode === "CS 310");
  assert.equal(cs310.status, "CONDITIONAL_LAB_GAP");
  assert.equal(cs310.unlocksDependents, false);
  const cs420Node = uk.nodeStates.find((n) => n.code === "CS 420");
  assert.equal(cs420Node.nodeState, "LOCKED");

  // Residency check blocks CS 490 transfer
  page.loadScenario("residency-check");
  const res = page.evaluatePlan();
  const cs490 = res.evaluations.find((e) => e.targetCode === "CS 490");
  assert.equal(cs490.status, "RESIDENCY_LOCKED");
  assert.equal(cs490.creditedUs, 0);
});

test("staging, removal, and transactional undo preserve version counter and state integrity", () => {
  const page = new CreditBridgePage(null);
  const v1 = page.version;
  const staged = page.stageTransferCourse({
    targetCode: "CS 320",
    externalCode: "DB-302",
    externalTitle: "Relational Databases",
    creditSystem: "ECTS",
    incomingCredits: 8,
    hasLab: true,
    topics: ["relational algebra", "sql", "b-tree indexing", "query optimization", "acid transactions", "write-ahead logging"],
  });
  assert.equal(staged.ok, true);
  assert.equal(page.version, v1 + 1);
  assert.equal(staged.evaluation.status, "VERIFIED_DIRECT");
  assert.equal(page.stagedTransfers.length, 3);

  const undone = page.undoLastChange();
  assert.equal(undone.ok, true);
  assert.equal(page.stagedTransfers.length, 2);
  assert.equal(page.version, v1 + 2);

  // Refuses staging an already completed home course without changing state
  const refused = page.stageTransferCourse({
    targetCode: "CS 101",
    externalCode: "DM-100",
    externalTitle: "Discrete Math",
    creditSystem: "ECTS",
    incomingCredits: 8,
    hasLab: false,
    topics: ["propositional logic"],
  });
  assert.equal(refused.ok, false);
  assert.equal(page.version, v1 + 2);
});

test("private student vault values never leak into agent state, bridge state, or peer query previews", () => {
  const page = new CreditBridgePage(null);
  page.privateVault.studentAlias = "SecretStudentNameXYZ";
  page.privateVault.studentId = "PRIV-ID-998877";
  page.privateVault.homeGpa = "3.99 / 4.00";
  page.privateVault.privateNotes = "CONFIDENTIAL_ADVISOR_NOTE";

  const stateJson = JSON.stringify(page.getState());
  const preview = buildAnonymizedPeerPreview(page.stagedTransfers);
  assert.ok(preview.length <= 140, `Preview exceeded 140 chars: ${preview.length}`);

  for (const secret of ["SecretStudentNameXYZ", "PRIV-ID-998877", "3.99 / 4.00", "CONFIDENTIAL_ADVISOR_NOTE"]) {
    assert.equal(stateJson.includes(secret), false, `Secret leaked into agent state: ${secret}`);
    assert.equal(preview.includes(secret), false, `Secret leaked into peer preview: ${secret}`);
  }

  const bridgeDefs = [];
  registerBridgeActions({ register: (d) => bridgeDefs.push(d) });
  assert.equal(bridgeDefs.length, 1);
  const bridgePayload = JSON.stringify(bridgeDefs[0].execute());
  assert.equal(bridgePayload.includes("SecretStudentNameXYZ"), false);
  assert.equal(bridgePayload.includes("PRIV-ID-998877"), false);
});

test("irreversible lock_transfer_petition enforces expectedVersion, returns sly_data receipt, and passes dialog check", () => {
  const page = new CreditBridgePage(null);
  const stale = page.lockTransferPetition({ targetTerm: "Fall 2027", expectedVersion: 999 });
  assert.equal(stale.ok, false);
  assert.equal(stale.field, "expectedVersion");

  const locked = page.lockTransferPetition(
    { targetTerm: "Fall 2027", expectedVersion: page.version },
    { student_id_token: "TOKEN-42" }
  );
  assert.equal(locked.ok, true);
  assert.match(locked.petitionId, /^CB-PET-[0-9A-F]{10}$/);
  assert.match(locked.sly_data.petition_receipt_code, /^PRIV-[0-9A-F]{12}$/);

  const manifest = JSON.parse(readFileSync(path.join(SITE_DIR, "agent-manifest.json"), "utf8"));
  const siteDefs = [];
  registerSiteActions({ register: (d) => siteDefs.push(d) });
  assert.deepEqual(
    siteDefs.map((d) => d.name).sort(),
    [...manifest.actions.agentTools].sort()
  );
  const lockDef = siteDefs.find((d) => d.name === "lock_transfer_petition");
  assert.equal(lockDef.effect, "irreversible");
  assert.deepEqual(lockDef.slyData.writes, ["petition_receipt_code"]);

  const dialogOk = AssistantMount.reviewDetails("lock_transfer_petition", {
    targetTerm: "Fall 2027",
    expectedVersion: App.page.version,
  });
  assert.equal(dialogOk.refusal, undefined);
  assert.equal(dialogOk["Target Term"], "Fall 2027");

  const dialogBad = AssistantMount.reviewDetails("lock_transfer_petition", {
    targetTerm: "X",
    expectedVersion: App.page.version,
  });
  assert.ok(dialogBad.refusal);
});

test("solveCurriculumGraph enforces maxTransferableCredits cap", () => {
  const manyTransfers = ["CS 201", "CS 210", "CS 310", "CS 320", "CS 330", "AI 340"].map((code) => ({
    targetCode: code,
    externalCode: `EXT-${code}`,
    externalTitle: "Full Coverage Course",
    creditSystem: "US_SEMESTER",
    incomingCredits: 4,
    hasLab: true,
    topics: [
      "trees", "hash tables", "graph traversal", "shortest paths", "dynamic programming", "asymptotic analysis",
      "assembly", "memory hierarchy", "caching", "pipelining", "virtual memory",
      "processes and threads", "cpu scheduling", "synchronization", "file systems",
      "relational algebra", "sql", "b-tree indexing", "query optimization", "acid transactions", "write-ahead logging",
      "tcp/ip", "http", "dns", "routing", "congestion control", "tls security",
      "supervised learning", "gradient descent", "regularization", "neural networks", "model evaluation",
    ],
  }));
  const solved = solveCurriculumGraph(["CS 101", "CS 102", "CS 230"], manyTransfers);
  assert.equal(solved.summary.transferCapExceeded, true);
  assert.equal(solved.summary.transferCredits, 20);
});
