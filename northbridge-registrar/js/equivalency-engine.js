// Deterministic syllabus articulation & credit equivalency engine for Northbridge Registrar.
// Pure JS (no DOM, no network) so page UI, site-actions.js, bridge-actions.js and Node tests
// all produce identical, auditable results.

import { CATALOG_BY_CODE, CATALOG_COURSES, INSTITUTION } from "./catalog-data.js";

const SYNONYM_GROUPS = [
  ["trees", "tree", "binary tree", "bst", "avl", "red-black tree"],
  ["hash tables", "hash table", "hashing", "hash map", "hashmap", "dictionary"],
  ["graph traversal", "graphs", "graph algorithms", "bfs", "dfs", "topological sort"],
  ["shortest paths", "shortest path", "dijkstra", "bellman-ford", "a*", "floyd-warshall"],
  ["dynamic programming", "dp", "memoization", "optimal substructure"],
  ["asymptotic analysis", "big-o", "complexity", "time complexity", "space complexity", "runtime analysis"],
  ["processes and threads", "processes", "threads", "multithreading", "concurrency", "process management"],
  ["cpu scheduling", "scheduling", "scheduler", "round robin", "mlfq"],
  ["synchronization", "locks", "mutex", "semaphores", "condition variables", "race conditions"],
  ["virtual memory", "paging", "page tables", "tlb", "address translation", "memory management"],
  ["file systems", "filesystem", "filesystems", "ntfs", "ext4", "inode", "journaling"],
  ["relational algebra", "relational model", "er modeling", "relations"],
  ["sql", "structured query language", "joins", "transactions sql"],
  ["b-tree indexing", "b-tree", "b+ tree", "b+tree", "indexing", "indexes", "storage engine"],
  ["query optimization", "query planning", "cost-based optimizer", "execution plans"],
  ["acid transactions", "acid", "transactions", "serializability", "isolation levels", "2pl"],
  ["write-ahead logging", "wal", "aries", "crash recovery", "redo undo", "recovery"],
  ["tcp/ip", "tcp", "udp", "ip", "transport layer", "network layer"],
  ["http", "https", "rest", "web protocols", "application layer"],
  ["dns", "domain name system", "name resolution"],
  ["routing", "bgp", "ospf", "forwarding", "ip routing"],
  ["congestion control", "flow control", "tcp congestion", "cubic", "bbr"],
  ["tls security", "tls", "ssl", "https security", "cryptography", "network security"],
  ["supervised learning", "regression", "classification", "linear regression", "logistic regression"],
  ["gradient descent", "sgd", "optimization", "backprop", "adam"],
  ["regularization", "l1", "l2", "overfitting", "bias-variance", "dropout"],
  ["neural networks", "deep learning", "mlp", "cnn", "transformers", "pytorch"],
  ["model evaluation", "cross validation", "precision recall", "roc", "generalization"],
  ["assembly", "x86", "arm", "risc-v", "isa", "machine code"],
  ["memory hierarchy", "cache", "caching", "l1 l2", "locality"],
  ["pipelining", "cpu pipeline", "hazards", "branch prediction", "processor design"],
  ["eigenvalues", "eigenvectors", "spectral", "diagonalization"],
  ["matrix decomposition", "svd", "lu decomposition", "linear systems", "matrices", "linear algebra"],
  ["conditional probability", "probability", "random variables", "distributions"],
  ["bayes theorem", "bayesian", "posterior", "prior"],
  ["expectation and variance", "expectation", "variance", "covariance", "central limit theorem"],
  ["propositional logic", "logic", "predicate logic", "truth tables", "first-order logic"],
  ["proof by induction", "induction", "mathematical proof", "proofs"],
  ["sets and relations", "set theory", "functions", "equivalence relations"],
  ["combinatorics", "counting", "permutations", "combinations", "pigeonhole"],
  ["graph basics", "discrete graphs", "trees discrete", "planar graphs"],
  ["consensus", "raft", "paxos", "byzantine", "distributed consensus"],
  ["replication", "state machine replication", "primary-backup", "quorum"],
  ["fault tolerance", "failover", "crash-stop", "network partitions", "cap theorem"],
  ["consistency models", "linearizability", "eventual consistency", "causal consistency"],
  ["agent orchestration", "multi-agent", "agents", "agent networks", "delegation"],
  ["tool calling", "function calling", "mcp", "tool schemas", "grounding"],
  ["protocol interoperability", "open protocols", "cors", "json schema", "federation"],
  ["privacy boundaries", "sly_data", "consent", "redaction", "access control"],
];

function normalizeText(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9+/#*\-\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function topicMatchesCorpus(canonicalTopic, normalizedCorpus, incomingTokens) {
  const normTopic = normalizeText(canonicalTopic);
  if (normalizedCorpus.includes(normTopic)) {
    return true;
  }
  const group = SYNONYM_GROUPS.find((g) => g.some((alias) => normalizeText(alias) === normTopic));
  if (group) {
    for (const alias of group) {
      const normAlias = normalizeText(alias);
      if (normAlias.length >= 2 && normalizedCorpus.includes(normAlias)) {
        return true;
      }
    }
  }
  const words = normTopic.split(" ").filter((w) => w.length >= 4);
  if (words.length >= 2) {
    const matchedWords = words.filter((w) => incomingTokens.has(w));
    return matchedWords.length >= Math.ceil(words.length * 0.6);
  }
  return false;
}

export function convertToUsCredits(rawCredits, creditSystem) {
  const sys = INSTITUTION.conversionRules[creditSystem];
  if (!sys) {
    return null;
  }
  const numeric = Number(rawCredits);
  if (!Number.isFinite(numeric) || numeric <= 0 || numeric > 60) {
    return null;
  }
  return Math.round(numeric * sys.toUsFactor * 100) / 100;
}

function scoreSingleCourse(targetCourse, incomingTitle, incomingTopics, incomingUsCredits, incomingHasLab) {
  const topicList = Array.isArray(incomingTopics)
    ? incomingTopics.map((t) => String(t || "").trim()).filter(Boolean)
    : String(incomingTopics || "")
        .split(/[,;\n]+/)
        .map((t) => t.trim())
        .filter(Boolean);

  const corpus = normalizeText(`${incomingTitle || ""} ${topicList.join(" ")}`);
  const tokens = new Set(corpus.split(" ").filter(Boolean));

  const matchedRequired = [];
  const missingRequired = [];
  for (const topic of targetCourse.requiredTopics) {
    if (topicMatchesCorpus(topic, corpus, tokens)) {
      matchedRequired.push(topic);
    } else {
      missingRequired.push(topic);
    }
  }

  const matchedElective = targetCourse.electiveTopics.filter((t) => topicMatchesCorpus(t, corpus, tokens));
  const requiredCoveragePct = Math.round((matchedRequired.length / targetCourse.requiredTopics.length) * 100);
  const creditRatio = Math.round((incomingUsCredits / targetCourse.usCredits) * 100) / 100;
  const labDeficit = Boolean(targetCourse.hasLab && incomingHasLab === false);

  let status = "NO_MATCH";
  let transferableUsCredits = 0;
  let explanation = "";

  if (targetCourse.inResidenceOnly) {
    status = "RESIDENCY_LOCKED";
    transferableUsCredits = 0;
    explanation = `${targetCourse.code} must be completed in residence at Northbridge and cannot be satisfied by external transfer credit.`;
  } else if (requiredCoveragePct >= INSTITUTION.policies.minDirectTopicCoveragePct) {
    if (creditRatio < INSTITUTION.policies.minCreditRatioForDirect) {
      status = "PARTIAL_ELECTIVE";
      transferableUsCredits = Math.min(targetCourse.usCredits, Math.round(incomingUsCredits * 10) / 10);
      explanation = `Syllabus topics align (${requiredCoveragePct}% required coverage), but converted credit weight (${incomingUsCredits} US cr) is below 75% of ${targetCourse.code} (${targetCourse.usCredits} US cr). Eligible as ${transferableUsCredits} US elective credits.`;
    } else if (labDeficit) {
      status = "CONDITIONAL_LAB_GAP";
      transferableUsCredits = Math.max(1, targetCourse.usCredits - 1);
      explanation = `Core theory matches (${requiredCoveragePct}% required coverage), but ${targetCourse.code} requires a graded lab component. Eligible for conditional credit (${transferableUsCredits} US cr) pending a 1-credit lab bridge module.`;
    } else {
      status = "DIRECT_EQUIVALENT";
      transferableUsCredits = targetCourse.usCredits;
      explanation = `Qualifies as direct equivalent to ${targetCourse.code} (${targetCourse.title}): ${requiredCoveragePct}% required topic overlap, sufficient credit weight (${incomingUsCredits} US cr), and lab parity satisfied.`;
    }
  } else if (requiredCoveragePct >= INSTITUTION.policies.minPartialTopicCoveragePct) {
    status = "PARTIAL_ELECTIVE";
    transferableUsCredits = Math.min(targetCourse.usCredits, Math.round(incomingUsCredits * 10) / 10);
    explanation = `Partial syllabus overlap (${requiredCoveragePct}% required topics matched). Missing core topics prevent direct substitution for ${targetCourse.code}, but course qualifies for ${transferableUsCredits} US credits toward CS upper/lower elective credit.`;
  } else {
    status = "NO_MATCH";
    transferableUsCredits = 0;
    explanation = `Insufficient syllabus overlap (${requiredCoveragePct}% of required topics matched) to articulate against ${targetCourse.code}.`;
  }

  return {
    targetCode: targetCourse.code,
    targetTitle: targetCourse.title,
    targetLevel: targetCourse.level,
    targetUsCredits: targetCourse.usCredits,
    targetHasLab: targetCourse.hasLab,
    minTransferGrade: targetCourse.minTransferGrade,
    prerequisitesAtNorthbridge: targetCourse.prerequisites,
    status,
    requiredCoveragePct,
    creditRatio,
    labDeficit,
    transferableUsCredits,
    matchedRequired,
    missingRequired,
    matchedElective,
    explanation,
  };
}

export function evaluateCourseEquivalency(args) {
  const incomingTitle = String(args?.incomingTitle || "").trim();
  const creditSystem = String(args?.creditSystem || "ECTS").trim().toUpperCase();
  const incomingCredits = Number(args?.incomingCredits);
  const incomingHasLab = args?.hasLab !== false;
  const targetCodeRaw = args?.targetCode ? String(args.targetCode).trim().toUpperCase() : "";

  if (!incomingTitle || incomingTitle.length < 2) {
    return { ok: false, field: "incomingTitle", reason: "Please provide the external course title (at least 2 characters)." };
  }
  if (!INSTITUTION.conversionRules[creditSystem]) {
    return {
      ok: false,
      field: "creditSystem",
      reason: `Unsupported credit system "${creditSystem}". Choose one of: ${Object.keys(INSTITUTION.conversionRules).join(", ")}.`,
    };
  }
  const incomingUsCredits = convertToUsCredits(incomingCredits, creditSystem);
  if (incomingUsCredits === null) {
    return { ok: false, field: "incomingCredits", reason: "Incoming credits must be a positive number up to 60." };
  }

  const topics = Array.isArray(args?.topics)
    ? args.topics
    : String(args?.topics || "")
        .split(/[,;\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);

  if (topics.length === 0) {
    return { ok: false, field: "topics", reason: "Please provide at least one syllabus topic keyword (e.g., trees, hash tables, dynamic programming)." };
  }

  if (targetCodeRaw) {
    const course = CATALOG_BY_CODE[targetCodeRaw];
    if (!course) {
      return {
        ok: false,
        field: "targetCode",
        reason: `Unknown Northbridge course code "${targetCodeRaw}". Valid codes: ${CATALOG_COURSES.map((c) => c.code).join(", ")}.`,
      };
    }
    const evaluation = scoreSingleCourse(course, incomingTitle, topics, incomingUsCredits, incomingHasLab);
    return {
      ok: true,
      institution: INSTITUTION.name,
      conversion: {
        inputCredits: incomingCredits,
        creditSystem,
        formula: INSTITUTION.conversionRules[creditSystem].formula,
        convertedUsCredits: incomingUsCredits,
      },
      bestMatch: evaluation,
      candidates: [evaluation],
    };
  }

  const scored = CATALOG_COURSES.map((course) =>
    scoreSingleCourse(course, incomingTitle, topics, incomingUsCredits, incomingHasLab)
  ).sort((a, b) => {
    const rank = { DIRECT_EQUIVALENT: 4, CONDITIONAL_LAB_GAP: 3, PARTIAL_ELECTIVE: 2, RESIDENCY_LOCKED: 1, NO_MATCH: 0 };
    if (rank[b.status] !== rank[a.status]) {
      return rank[b.status] - rank[a.status];
    }
    if (b.requiredCoveragePct !== a.requiredCoveragePct) {
      return b.requiredCoveragePct - a.requiredCoveragePct;
    }
    return b.matchedElective.length - a.matchedElective.length;
  });

  return {
    ok: true,
    institution: INSTITUTION.name,
    conversion: {
      inputCredits: incomingCredits,
      creditSystem,
      formula: INSTITUTION.conversionRules[creditSystem].formula,
      convertedUsCredits: incomingUsCredits,
    },
    bestMatch: scored[0],
    candidates: scored.slice(0, 3),
  };
}
