// Pure deterministic prerequisite DAG solver, credit conversion calculator,
// transactional undo helpers, and PII-redacted peer query builder.

import { COURSE_BY_CODE, DEGREE_BLUEPRINT } from "./curriculum-data.js";

function normalize(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/[^a-z0-9+/#*\-\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function convertCreditsToUs(rawCredits, creditSystem) {
  const scale = DEGREE_BLUEPRINT.creditScales[creditSystem];
  if (!scale) {
    return null;
  }
  const n = Number(rawCredits);
  if (!Number.isFinite(n) || n <= 0 || n > 60) {
    return null;
  }
  return Math.round(n * scale.toUsFactor * 100) / 100;
}

export function evaluateSingleTransfer(course, staged) {
  const convertedUs = convertCreditsToUs(staged.incomingCredits, staged.creditSystem) || 0;
  const topicList = Array.isArray(staged.topics)
    ? staged.topics
    : String(staged.topics || "")
        .split(/[,;\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
  const corpus = normalize(`${staged.externalTitle} ${topicList.join(" ")}`);

  const matched = [];
  const missing = [];
  for (const t of course.coreTopics) {
    const nt = normalize(t);
    const words = nt.split(" ").filter((w) => w.length >= 4);
    const hit = corpus.includes(nt) || (words.length >= 2 && words.filter((w) => corpus.includes(w)).length >= Math.ceil(words.length * 0.6));
    if (hit) {
      matched.push(t);
    } else {
      missing.push(t);
    }
  }

  const coveragePct = Math.round((matched.length / course.coreTopics.length) * 100);
  const creditRatio = Math.round((convertedUs / course.credits) * 100) / 100;
  const labGap = Boolean(course.hasLab && staged.hasLab === false);

  let status = "INSUFFICIENT_OVERLAP";
  let creditedUs = 0;
  let unlocksDependents = false;
  let note = "";

  if (course.inResidenceOnly) {
    status = "RESIDENCY_LOCKED";
    creditedUs = 0;
    unlocksDependents = false;
    note = `${course.code} must be completed in residence and cannot be fulfilled by external transfer.`;
  } else if (coveragePct >= 60 && creditRatio >= 0.75 && !labGap) {
    status = "VERIFIED_DIRECT";
    creditedUs = course.credits;
    unlocksDependents = true;
    note = `Direct equivalent (${coveragePct}% core overlap, ${convertedUs} US cr, lab parity met).`;
  } else if (coveragePct >= 60 && labGap) {
    status = "CONDITIONAL_LAB_GAP";
    creditedUs = Math.max(1, course.credits - 1);
    unlocksDependents = false;
    note = `Theory matches (${coveragePct}%), but missing graded lab; blocks dependent courses until 1-credit lab bridge is completed.`;
  } else if (coveragePct >= 30) {
    status = "PARTIAL_ELECTIVE";
    creditedUs = Math.min(course.credits, Math.round(convertedUs * 10) / 10);
    unlocksDependents = false;
    note = `Partial match (${coveragePct}% overlap); counts as elective credit only and does not satisfy ${course.code} prerequisite.`;
  } else {
    status = "INSUFFICIENT_OVERLAP";
    creditedUs = 0;
    unlocksDependents = false;
    note = `Only ${coveragePct}% core topic match; insufficient for transfer credit.`;
  }

  return {
    targetCode: course.code,
    externalCode: staged.externalCode || "EXT",
    externalTitle: staged.externalTitle,
    creditSystem: staged.creditSystem,
    incomingCredits: staged.incomingCredits,
    convertedUsCredits: convertedUs,
    hasLab: staged.hasLab !== false,
    coveragePct,
    creditRatio,
    labGap,
    status,
    creditedUs,
    unlocksDependents,
    matchedTopics: matched,
    missingTopics: missing,
    note,
  };
}

export function solveCurriculumGraph(completedHome, stagedTransfers) {
  const completedSet = new Set(completedHome);
  const stagedByTarget = new Map();
  const evaluations = [];

  for (const item of stagedTransfers) {
    const course = COURSE_BY_CODE[item.targetCode];
    if (!course) {
      continue;
    }
    const ev = evaluateSingleTransfer(course, item);
    stagedByTarget.set(item.targetCode, ev);
    evaluations.push(ev);
  }

  // Courses whose prerequisites are satisfied by home completion OR verified direct transfer
  const satisfiedForPrereqs = new Set(completedSet);
  for (const ev of evaluations) {
    if (ev.unlocksDependents) {
      satisfiedForPrereqs.add(ev.targetCode);
    }
  }

  const nodes = DEGREE_BLUEPRINT.courses.map((course) => {
    const missingPrereqs = course.prerequisites.filter((p) => !satisfiedForPrereqs.has(p));
    const transferEval = stagedByTarget.get(course.code) || null;
    let nodeState = "LOCKED";
    if (completedSet.has(course.code)) {
      nodeState = "COMPLETED";
    } else if (transferEval) {
      if (transferEval.status === "VERIFIED_DIRECT") {
        nodeState = "TRANSFER_VERIFIED";
      } else if (transferEval.status === "RESIDENCY_LOCKED") {
        nodeState = "RESIDENCY_BLOCKED";
      } else {
        nodeState = "TRANSFER_CONDITIONAL";
      }
    } else if (course.inResidenceOnly && missingPrereqs.length === 0) {
      nodeState = "UNLOCKED_RESIDENCE";
    } else if (missingPrereqs.length === 0) {
      nodeState = "UNLOCKED";
    }

    return {
      ...course,
      nodeState,
      missingPrereqs,
      transferEval,
      isSatisfied: completedSet.has(course.code) || Boolean(transferEval?.unlocksDependents),
    };
  });

  const homeCredits = DEGREE_BLUEPRINT.courses
    .filter((c) => completedSet.has(c.code))
    .reduce((sum, c) => sum + c.credits, 0);

  const rawTransferCredits = evaluations.reduce((sum, ev) => sum + ev.creditedUs, 0);
  const transferCredits = Math.min(DEGREE_BLUEPRINT.maxTransferableCredits, Math.round(rawTransferCredits * 10) / 10);
  const transferCapExceeded = rawTransferCredits > DEGREE_BLUEPRINT.maxTransferableCredits;

  const totalEarnedCredits = Math.min(DEGREE_BLUEPRINT.totalRequiredCredits, Math.round((homeCredits + transferCredits) * 10) / 10);
  const progressPct = Math.round((totalEarnedCredits / DEGREE_BLUEPRINT.totalRequiredCredits) * 100);
  const unlockedNextCourses = nodes.filter((n) => n.nodeState === "UNLOCKED" || n.nodeState === "UNLOCKED_RESIDENCE").map((n) => n.code);
  const blockedTransfers = evaluations.filter((ev) => !ev.unlocksDependents).map((ev) => ({
    targetCode: ev.targetCode,
    status: ev.status,
    note: ev.note,
  }));

  // Compute edges with status so the SVG DAG highlights active unlock chains
  const edges = [];
  for (const course of DEGREE_BLUEPRINT.courses) {
    for (const prereq of course.prerequisites) {
      const fromSatisfied = satisfiedForPrereqs.has(prereq);
      const fromTransfer = stagedByTarget.get(prereq)?.unlocksDependents === true;
      edges.push({
        from: prereq,
        to: course.code,
        satisfied: fromSatisfied,
        viaTransfer: fromTransfer,
      });
    }
  }

  return {
    nodes,
    edges,
    evaluations,
    summary: {
      homeCredits,
      transferCredits,
      rawTransferCredits: Math.round(rawTransferCredits * 10) / 10,
      transferCap: DEGREE_BLUEPRINT.maxTransferableCredits,
      transferCapExceeded,
      totalEarnedCredits,
      totalRequiredCredits: DEGREE_BLUEPRINT.totalRequiredCredits,
      remainingCredits: Math.max(0, Math.round((DEGREE_BLUEPRINT.totalRequiredCredits - totalEarnedCredits) * 10) / 10),
      progressPct,
      unlockedNextCount: unlockedNextCourses.length,
      unlockedNextCourses,
      verifiedTransferCount: evaluations.filter((e) => e.status === "VERIFIED_DIRECT").length,
      warningCount: blockedTransfers.length,
      blockedTransfers,
    },
  };
}

/**
 * Builds a strict < 140-character anonymized peer query string for the OAW Consent Card.
 * Guarantees zero student name, student ID, GPA, or private advisor notes ever leave the browser.
 */
export function buildAnonymizedPeerPreview(stagedTransfers) {
  if (!stagedTransfers.length) {
    return "Ask Northbridge Registrar for CS/AI course catalog and ECTS-to-US credit conversion policy.";
  }
  const first = stagedTransfers[0];
  const topicSnippet = (first.topics || []).slice(0, 4).join(", ");
  const raw = `Check ${first.targetCode} eq for ${first.incomingCredits} ${first.creditSystem} ${first.externalTitle} (${first.hasLab !== false ? "lab" : "no lab"}; ${topicSnippet}).`;
  return raw.length <= 138 ? raw : `${raw.slice(0, 135)}...`;
}

export function deterministicDigestHex(input) {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  let h3 = 0x243f6a88;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i * 3), 0x85ebca6b) >>> 0;
    h3 = Math.imul(h3 ^ (ch * 7 + i), 0xc2b2ae35) >>> 0;
  }
  return [h1, h2, h3].map((v) => v.toString(16).padStart(8, "0")).join("").toUpperCase();
}
