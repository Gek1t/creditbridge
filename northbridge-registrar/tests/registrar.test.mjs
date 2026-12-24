// Node 24 unit tests for Northbridge Institute of Technology Registrar Desk.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { CATALOG_COURSES } from "../js/catalog-data.js";
import { convertToUsCredits, evaluateCourseEquivalency } from "../js/equivalency-engine.js";
import { App, RegistrarPage } from "../js/app.js";
import { AssistantMount } from "../site.js";
import { registerActions as registerSiteActions } from "../site-actions.js";
import { registerActions as registerBridgeActions } from "../bridge/bridge-actions.js";

const SITE_DIR = path.resolve(import.meta.dirname, "..");

test("credit conversion rules compute exact deterministic US credits", () => {
  assert.equal(convertToUsCredits(8, "ECTS"), 4);
  assert.equal(convertToUsCredits(16, "UK_CATS"), 4);
  assert.equal(convertToUsCredits(6, "QUARTER"), 4);
  assert.equal(convertToUsCredits(3, "US_SEMESTER"), 3);
  assert.equal(convertToUsCredits(-2, "ECTS"), null);
  assert.equal(convertToUsCredits(8, "UNKNOWN"), null);
});

test("equivalency engine distinguishes DIRECT_EQUIVALENT, CONDITIONAL_LAB_GAP, PARTIAL_ELECTIVE, and RESIDENCY_LOCKED", () => {
  const direct = evaluateCourseEquivalency({
    incomingTitle: "Algorithms & Data Structures",
    creditSystem: "ECTS",
    incomingCredits: 8,
    hasLab: true,
    topics: ["trees", "hash tables", "graph traversal", "shortest paths", "dynamic programming", "asymptotic analysis"],
    targetCode: "CS 201",
  });
  assert.equal(direct.ok, true);
  assert.equal(direct.bestMatch.status, "DIRECT_EQUIVALENT");
  assert.equal(direct.bestMatch.transferableUsCredits, 4);

  const labGap = evaluateCourseEquivalency({
    incomingTitle: "Operating Systems Lecture",
    creditSystem: "UK_CATS",
    incomingCredits: 16,
    hasLab: false,
    topics: ["processes and threads", "cpu scheduling", "synchronization", "virtual memory", "file systems"],
    targetCode: "CS 310",
  });
  assert.equal(labGap.ok, true);
  assert.equal(labGap.bestMatch.status, "CONDITIONAL_LAB_GAP");
  assert.equal(labGap.bestMatch.labDeficit, true);

  const residency = evaluateCourseEquivalency({
    incomingTitle: "External Capstone Project",
    creditSystem: "US_SEMESTER",
    incomingCredits: 4,
    hasLab: true,
    topics: ["system architecture", "empirical benchmark", "security audit", "reproducible release"],
    targetCode: "CS 490",
  });
  assert.equal(residency.ok, true);
  assert.equal(residency.bestMatch.status, "RESIDENCY_LOCKED");
  assert.equal(residency.bestMatch.transferableUsCredits, 0);
});

test("registrar page bookmarks and advisory receipt enforce version counter and validation", () => {
  const page = new RegistrarPage(null);
  assert.equal(page.version, 1);

  const badCode = page.bookmarkCourse("CS 999");
  assert.equal(badCode.ok, false);
  assert.equal(page.version, 1);

  const bm = page.bookmarkCourse("CS 320", "WAL coverage check");
  assert.equal(bm.ok, true);
  assert.equal(page.version, 2);

  const stale = page.issueAdvisoryLetter({
    courseCode: "CS 320",
    externalTitle: "Database Engines",
    creditSystem: "ECTS",
    incomingCredits: 8,
    expectedVersion: 1,
  });
  assert.equal(stale.ok, false);
  assert.equal(stale.field, "expectedVersion");

  const issued = page.issueAdvisoryLetter({
    courseCode: "CS 320",
    externalTitle: "Database Engines",
    creditSystem: "ECTS",
    incomingCredits: 8,
    expectedVersion: 2,
  });
  assert.equal(issued.ok, true);
  assert.match(issued.referenceId, /^NIT-ADV-[0-9A-F]{10}$/);
  assert.equal(issued.binding, false);
});

test("site actions and bridge actions align with agent-manifest.json and reviewDetails", () => {
  const manifest = JSON.parse(readFileSync(path.join(SITE_DIR, "agent-manifest.json"), "utf8"));
  const siteDefs = [];
  registerSiteActions({ register: (d) => siteDefs.push(d) });
  assert.deepEqual(
    siteDefs.map((d) => d.name).sort(),
    [...manifest.actions.agentTools].sort()
  );
  assert.equal(siteDefs.find((d) => d.name === "issue_advisory_letter").effect, "irreversible");

  const bridgeDefs = [];
  registerBridgeActions({ register: (d) => bridgeDefs.push(d) });
  assert.equal(bridgeDefs.length, 2);
  for (const def of bridgeDefs) {
    assert.equal(def.effect, "read");
    assert.equal(def.availability, "bridge");
    assert.deepEqual(def.callerOrigins, ["*"]);
  }

  const validDialog = AssistantMount.reviewDetails("issue_advisory_letter", {
    courseCode: CATALOG_COURSES[2].code,
    externalTitle: "Algorithms & Complexity",
    creditSystem: "ECTS",
    incomingCredits: 8,
    expectedVersion: App.page.version,
  });
  assert.equal(validDialog.refusal, undefined);
  assert.match(validDialog["Northbridge Course"], /^CS 201/);

  const refusedDialog = AssistantMount.reviewDetails("issue_advisory_letter", {
    courseCode: "CS 201",
    externalTitle: "A",
    creditSystem: "ECTS",
    incomingCredits: 8,
    expectedVersion: App.page.version,
  });
  assert.ok(refusedDialog.refusal);
});
