// CreditBridge Student Transfer Blueprint UI + single exported App.page state.
// Both manual interactive DAG controls and website_* agent actions call these exact methods.

import { COURSE_BY_CODE, DEGREE_BLUEPRINT, PRESET_SCENARIOS } from "./curriculum-data.js";
import {
  buildAnonymizedPeerPreview,
  convertCreditsToUs,
  deterministicDigestHex,
  solveCurriculumGraph,
} from "./dag-engine.js";

const SVG_NS = "http://www.w3.org/2000/svg";

export class CreditBridgePage {
  constructor(doc = typeof document !== "undefined" ? document : null) {
    this.doc = doc;
    this.version = 1;
    this.activeScenarioId = "ects-exchange";
    const initial = PRESET_SCENARIOS[this.activeScenarioId];
    this.completedHome = [...initial.completedHome];
    this.stagedTransfers = initial.stagedTransfers.map((t) => ({ ...t, topics: [...t.topics] }));
    this.selectedCourseCode = "CS 201";
    this.undoStack = [];
    this.lastActionDiff = "Loaded default ECTS Exchange blueprint (2 verified core transfers).";

    // Browser-local private student record — NEVER exposed in public bridge actions or peer requests.
    this.privateVault = {
      studentAlias: "Alex Chen (Demo)",
      studentId: "STU-2026-8419",
      homeGpa: "3.84 / 4.00",
      privateNotes: "Keep graduation target Spring 2028; prefer systems track.",
    };

    this.lockedPetitions = [];
    this.latestPetition = null;
  }

  static courseCodes() {
    return DEGREE_BLUEPRINT.courses.map((c) => c.code);
  }

  static publicBlueprintState() {
    return {
      programId: DEGREE_BLUEPRINT.programId,
      programName: DEGREE_BLUEPRINT.programName,
      totalRequiredCredits: DEGREE_BLUEPRINT.totalRequiredCredits,
      maxTransferableCredits: DEGREE_BLUEPRINT.maxTransferableCredits,
      creditScales: DEGREE_BLUEPRINT.creditScales,
      partnerDirectory: DEGREE_BLUEPRINT.partnerDirectory,
      courses: DEGREE_BLUEPRINT.courses.map((c) => ({
        code: c.code,
        title: c.title,
        credits: c.credits,
        stage: c.stage,
        prerequisites: [...c.prerequisites],
        hasLab: c.hasLab,
        inResidenceOnly: c.inResidenceOnly,
        coreTopics: [...c.coreTopics],
      })),
    };
  }

  static factsIn(doc) {
    if (!doc) {
      return {
        privacyGuarantee: "Student name, student ID, GPA, and private notes remain in browser memory and are excluded from peer queries.",
        partnerUrl: DEGREE_BLUEPRINT.partnerDirectory.northbridge.url,
      };
    }
    const partnerLink = doc.querySelector("#partner-northbridge-link");
    return {
      privacyGuarantee: doc.querySelector("#privacy-guarantee-text")?.textContent?.trim() || "",
      partnerUrl: partnerLink?.getAttribute("href") || DEGREE_BLUEPRINT.partnerDirectory.northbridge.url,
    };
  }

  _pushUndo(label) {
    this.undoStack.push({
      label,
      completedHome: [...this.completedHome],
      stagedTransfers: this.stagedTransfers.map((t) => ({ ...t, topics: [...t.topics] })),
      activeScenarioId: this.activeScenarioId,
    });
    if (this.undoStack.length > 25) {
      this.undoStack.shift();
    }
  }

  getState() {
    const solved = solveCurriculumGraph(this.completedHome, this.stagedTransfers);
    return {
      ...CreditBridgePage.publicBlueprintState(),
      pageFacts: CreditBridgePage.factsIn(this.doc),
      version: this.version,
      activeScenarioId: this.activeScenarioId,
      completedHome: [...this.completedHome],
      stagedTransfers: this.stagedTransfers.map((t) => ({ ...t, topics: [...t.topics] })),
      evaluations: solved.evaluations,
      auditSummary: solved.summary,
      undoDepth: this.undoStack.length,
      lastActionDiff: this.lastActionDiff,
      anonymizedPeerQueryPreview: buildAnonymizedPeerPreview(this.stagedTransfers),
      latestPetition: this.latestPetition
        ? {
            petitionId: this.latestPetition.petitionId,
            lockedAt: this.latestPetition.lockedAt,
            targetTerm: this.latestPetition.targetTerm,
            courseCount: this.latestPetition.courseCount,
            transferCredits: this.latestPetition.transferCredits,
            digestSha: this.latestPetition.digestSha,
          }
        : null,
      // Explicitly omit privateVault (studentId, GPA, notes) from agent-visible state by default
      privateVaultStoredLocally: true,
    };
  }

  evaluatePlan() {
    const solved = solveCurriculumGraph(this.completedHome, this.stagedTransfers);
    return {
      ok: true,
      version: this.version,
      auditSummary: solved.summary,
      evaluations: solved.evaluations,
      nodeStates: solved.nodes.map((n) => ({
        code: n.code,
        title: n.title,
        nodeState: n.nodeState,
        missingPrereqs: n.missingPrereqs,
      })),
    };
  }

  loadScenario(scenarioId) {
    const preset = PRESET_SCENARIOS[scenarioId];
    if (!preset) {
      return { ok: false, field: "scenarioId", reason: `Unknown scenario "${scenarioId}".` };
    }
    this._pushUndo(`Before switching to ${preset.label}`);
    this.activeScenarioId = scenarioId;
    this.completedHome = [...preset.completedHome];
    this.stagedTransfers = preset.stagedTransfers.map((t) => ({ ...t, topics: [...t.topics] }));
    this.selectedCourseCode = preset.stagedTransfers[0]?.targetCode || "CS 201";
    this.version += 1;
    this.lastActionDiff = `Loaded scenario: ${preset.label} (${this.stagedTransfers.length} staged transfer courses).`;
    this.clearRefusal("#stage-error");
    this.clearRefusal("#petition-error");
    this.renderAll();
    return { ok: true, version: this.version, scenarioId, auditSummary: solveCurriculumGraph(this.completedHome, this.stagedTransfers).summary };
  }

  stageTransferCourse(args) {
    const targetCode = String(args?.targetCode || "").trim().toUpperCase();
    const externalCode = String(args?.externalCode || "EXT-100").trim().slice(0, 24);
    const externalTitle = String(args?.externalTitle || "").trim();
    const creditSystem = String(args?.creditSystem || "ECTS").trim().toUpperCase();
    const incomingCredits = Number(args?.incomingCredits);
    const hasLab = args?.hasLab !== false;
    const topics = Array.isArray(args?.topics)
      ? args.topics.map((t) => String(t || "").trim()).filter(Boolean)
      : String(args?.topics || "")
          .split(/[,;\n]+/)
          .map((t) => t.trim())
          .filter(Boolean);

    if (!COURSE_BY_CODE[targetCode]) {
      return {
        ok: false,
        field: "targetCode",
        reason: `Unknown target course "${targetCode}". Valid codes: ${CreditBridgePage.courseCodes().join(", ")}.`,
      };
    }
    if (this.completedHome.includes(targetCode)) {
      return {
        ok: false,
        field: "targetCode",
        reason: `${targetCode} is already completed on the home transcript and does not need transfer credit.`,
      };
    }
    if (!externalTitle || externalTitle.length < 2) {
      return { ok: false, field: "externalTitle", reason: "External course title must be at least 2 characters." };
    }
    if (!DEGREE_BLUEPRINT.creditScales[creditSystem]) {
      return { ok: false, field: "creditSystem", reason: `Unsupported credit system "${creditSystem}".` };
    }
    if (convertCreditsToUs(incomingCredits, creditSystem) === null) {
      return { ok: false, field: "incomingCredits", reason: "Incoming credits must be between 0.5 and 60." };
    }
    if (topics.length === 0) {
      return { ok: false, field: "topics", reason: "Provide at least one syllabus topic keyword." };
    }

    this._pushUndo(`Before staging ${externalCode} -> ${targetCode}`);
    const entry = { targetCode, externalCode, externalTitle, creditSystem, incomingCredits, hasLab, topics };
    const idx = this.stagedTransfers.findIndex((t) => t.targetCode === targetCode);
    if (idx >= 0) {
      this.stagedTransfers[idx] = entry;
    } else {
      this.stagedTransfers.push(entry);
    }
    this.selectedCourseCode = targetCode;
    this.version += 1;
    const solved = solveCurriculumGraph(this.completedHome, this.stagedTransfers);
    const ev = solved.evaluations.find((e) => e.targetCode === targetCode);
    this.lastActionDiff = `Staged ${externalCode} (${incomingCredits} ${creditSystem}) → ${targetCode}: ${ev?.status || "UPDATED"}.`;
    this.clearRefusal("#stage-error");
    this.clearRefusal("#petition-error");
    this.renderAll();

    return {
      ok: true,
      version: this.version,
      staged: entry,
      evaluation: ev,
      auditSummary: solved.summary,
    };
  }

  removeTransferCourse(targetCodeRaw) {
    const targetCode = String(targetCodeRaw || "").trim().toUpperCase();
    const exists = this.stagedTransfers.some((t) => t.targetCode === targetCode);
    if (!exists) {
      return {
        ok: false,
        field: "targetCode",
        reason: `${targetCode} is not currently in the staged transfer plan.`,
      };
    }
    this._pushUndo(`Before removing staged transfer for ${targetCode}`);
    this.stagedTransfers = this.stagedTransfers.filter((t) => t.targetCode !== targetCode);
    this.version += 1;
    const solved = solveCurriculumGraph(this.completedHome, this.stagedTransfers);
    this.lastActionDiff = `Removed staged transfer mapping for ${targetCode}.`;
    this.clearRefusal("#petition-error");
    this.renderAll();
    return {
      ok: true,
      removed: targetCode,
      version: this.version,
      auditSummary: solved.summary,
    };
  }

  undoLastChange() {
    if (!this.undoStack.length) {
      return { ok: false, field: "undo", reason: "Nothing to undo: transfer plan is already at its initial state." };
    }
    const prev = this.undoStack.pop();
    this.completedHome = prev.completedHome;
    this.stagedTransfers = prev.stagedTransfers;
    this.activeScenarioId = prev.activeScenarioId;
    this.version += 1;
    this.lastActionDiff = `Reverted change (${prev.label}).`;
    this.clearRefusal("#stage-error");
    this.clearRefusal("#petition-error");
    this.renderAll();
    return {
      ok: true,
      reverted: prev.label,
      version: this.version,
      undoDepth: this.undoStack.length,
      auditSummary: solveCurriculumGraph(this.completedHome, this.stagedTransfers).summary,
    };
  }

  toggleHomeCompleted(code) {
    if (!COURSE_BY_CODE[code]) {
      return;
    }
    this._pushUndo(`Before toggling home completion on ${code}`);
    if (this.completedHome.includes(code)) {
      this.completedHome = this.completedHome.filter((c) => c !== code);
      this.lastActionDiff = `Unmarked ${code} as completed on home transcript.`;
    } else {
      this.completedHome.push(code);
      this.stagedTransfers = this.stagedTransfers.filter((t) => t.targetCode !== code);
      this.lastActionDiff = `Marked ${code} as completed on home transcript.`;
    }
    this.version += 1;
    this.renderAll();
  }

  checkPetition(args) {
    const targetTerm = String(args?.targetTerm || "").trim();
    const expectedVersion = args?.expectedVersion;

    if (!targetTerm || targetTerm.length < 3 || targetTerm.length > 40) {
      return { ok: false, field: "targetTerm", reason: "Specify the target enrollment term (e.g., Fall 2027), 3 to 40 characters." };
    }
    if (typeof expectedVersion === "number" && expectedVersion !== this.version) {
      return {
        ok: false,
        field: "expectedVersion",
        reason: `Transfer plan changed (expected version ${expectedVersion}, current version ${this.version}). Read the latest plan state and try again.`,
      };
    }
    if (!this.stagedTransfers.length) {
      return {
        ok: false,
        field: "stagedTransfers",
        reason: "Cannot lock an empty transfer petition. Stage at least one external transfer course first.",
      };
    }

    const solved = solveCurriculumGraph(this.completedHome, this.stagedTransfers);
    const courseLines = solved.evaluations.map(
      (ev) => `${ev.externalCode} → ${ev.targetCode} (${ev.creditedUs} US cr, ${ev.status})`
    );
    return {
      ok: true,
      targetTerm,
      courseCount: solved.evaluations.length,
      transferCredits: solved.summary.transferCredits,
      warningCount: solved.summary.warningCount,
      coursesSummary: courseLines.join("; "),
      unlockedNext: solved.summary.unlockedNextCourses.join(", ") || "None",
    };
  }

  lockTransferPetition(args, slyInput = {}) {
    const check = this.checkPetition(args);
    if (!check.ok) {
      return check;
    }
    const solved = solveCurriculumGraph(this.completedHome, this.stagedTransfers);
    const lockedAt = new Date().toISOString();
    const canonicalPayload = JSON.stringify({
      programId: DEGREE_BLUEPRINT.programId,
      targetTerm: check.targetTerm,
      lockedAt,
      courses: solved.evaluations.map((e) => ({
        targetCode: e.targetCode,
        externalCode: e.externalCode,
        creditedUs: e.creditedUs,
        status: e.status,
      })),
    });
    const digestSha = deterministicDigestHex(canonicalPayload);
    const petitionId = `CB-PET-${digestSha.slice(0, 10)}`;
    const privateReceiptCode = `PRIV-${deterministicDigestHex(`${petitionId}|${slyInput?.student_id_token || this.privateVault.studentId}`).slice(0, 12)}`;

    const petition = {
      ok: true,
      petitionId,
      lockedAt,
      targetTerm: check.targetTerm,
      courseCount: check.courseCount,
      transferCredits: check.transferCredits,
      warningCount: check.warningCount,
      unlockedNextCourses: solved.summary.unlockedNextCourses,
      courses: solved.evaluations,
      digestSha,
      note: "Locked locally in browser memory as a portable JSON petition packet (zero PII sent to any external server; not an official registrar filing).",
    };

    this.lockedPetitions.unshift(petition);
    this.latestPetition = petition;
    this.version += 1;
    this.lastActionDiff = `Locked transfer petition ${petitionId} for ${check.targetTerm} (${check.transferCredits} US cr).`;
    this.clearRefusal("#petition-error");
    this.renderAll();

    return {
      ...petition,
      version: this.version,
      // Returned via OAW sly_data channel so visitor sees private receipt code without LLM seeing it
      sly_data: {
        petition_receipt_code: privateReceiptCode,
      },
    };
  }

  clearRefusal(selector) {
    if (!this.doc) {
      return;
    }
    const el = this.doc.querySelector(selector);
    if (el) {
      el.textContent = "";
      el.hidden = true;
    }
  }

  mount() {
    if (!this.doc) {
      return;
    }
    this.populateControls();
    this.bindEvents();
    this.renderAll();
  }

  populateControls() {
    const scenarioSel = this.doc.querySelector("#scenario-select");
    if (scenarioSel) {
      scenarioSel.innerHTML = Object.values(PRESET_SCENARIOS)
        .map((s) => `<option value="${s.id}">${s.label}</option>`)
        .join("");
      scenarioSel.value = this.activeScenarioId;
    }

    const targetSel = this.doc.querySelector("#stage-target");
    if (targetSel) {
      targetSel.innerHTML = DEGREE_BLUEPRINT.courses
        .map((c) => `<option value="${c.code}">${c.code} — ${c.title} (${c.credits} cr)${c.inResidenceOnly ? " [Residence Only]" : ""}</option>`)
        .join("");
      targetSel.value = "CS 320";
    }
  }

  bindEvents() {
    const scenarioSel = this.doc.querySelector("#scenario-select");
    if (scenarioSel) {
      scenarioSel.addEventListener("change", () => this.loadScenario(scenarioSel.value));
    }

    const undoBtn = this.doc.querySelector("#undo-btn");
    if (undoBtn) {
      undoBtn.addEventListener("click", () => this.undoLastChange());
    }

    const vaultInputs = [
      ["#vault-name", "studentAlias"],
      ["#vault-id", "studentId"],
      ["#vault-gpa", "homeGpa"],
      ["#vault-notes", "privateNotes"],
    ];
    for (const [sel, key] of vaultInputs) {
      const el = this.doc.querySelector(sel);
      if (el) {
        el.value = this.privateVault[key];
        el.addEventListener("input", () => {
          this.privateVault[key] = el.value;
          this.renderPrivacyShield();
        });
      }
    }

    const stageForm = this.doc.querySelector("#stage-form");
    if (stageForm) {
      stageForm.addEventListener("submit", (event) => {
        event.preventDefault();
        const err = this.doc.querySelector("#stage-error");
        const res = this.stageTransferCourse({
          targetCode: this.doc.querySelector("#stage-target")?.value,
          externalCode: this.doc.querySelector("#stage-ext-code")?.value,
          externalTitle: this.doc.querySelector("#stage-ext-title")?.value,
          creditSystem: this.doc.querySelector("#stage-system")?.value,
          incomingCredits: Number(this.doc.querySelector("#stage-credits")?.value),
          hasLab: Boolean(this.doc.querySelector("#stage-lab")?.checked),
          topics: this.doc.querySelector("#stage-topics")?.value,
        });
        if (!res.ok && err) {
          err.textContent = res.reason;
          err.hidden = false;
        }
      });
    }

    const petitionForm = this.doc.querySelector("#petition-form");
    if (petitionForm) {
      petitionForm.addEventListener("submit", (event) => {
        event.preventDefault();
        const err = this.doc.querySelector("#petition-error");
        const res = this.lockTransferPetition({
          targetTerm: this.doc.querySelector("#petition-term")?.value,
          expectedVersion: this.version,
        });
        if (!res.ok && err) {
          err.textContent = res.reason;
          err.hidden = false;
        }
      });
    }
  }

  renderAll() {
    if (!this.doc) {
      return;
    }
    const solved = solveCurriculumGraph(this.completedHome, this.stagedTransfers);
    this.renderKpis(solved);
    this.renderDag(solved);
    this.renderInspector(solved);
    this.renderStagedTable(solved);
    this.renderPrivacyShield();
    this.renderPetitions();
  }

  renderKpis(solved) {
    const s = solved.summary;
    const setText = (sel, val) => {
      const el = this.doc.querySelector(sel);
      if (el) {
        el.textContent = val;
      }
    };
    setText("#kpi-transfer", `${s.transferCredits} / ${s.transferCap} US cr`);
    setText("#kpi-progress", `${s.progressPct}% (${s.totalEarnedCredits}/${s.totalRequiredCredits} cr)`);
    setText("#kpi-unlocked", `${s.unlockedNextCount} courses`);
    setText("#kpi-version", `v${this.version}`);
    setText("#diff-banner-text", this.lastActionDiff);

    const undoBtn = this.doc.querySelector("#undo-btn");
    if (undoBtn) {
      undoBtn.disabled = this.undoStack.length === 0;
      undoBtn.textContent = `Undo (${this.undoStack.length})`;
    }
  }

  renderDag(solved) {
    const svg = this.doc.querySelector("#dag-svg");
    if (!svg || typeof svg.appendChild !== "function") {
      return;
    }
    svg.innerHTML = "";

    const colX = [24, 248, 472, 696];
    const rowY = [54, 150, 246, 342];
    const nodeW = 196;
    const nodeH = 74;

    const defs = this.doc.createElementNS(SVG_NS, "defs");
    for (const [id, color] of [
      ["arrow-muted", "#94a3b8"],
      ["arrow-active", "#1e3a8a"],
      ["arrow-transfer", "#047857"],
    ]) {
      const marker = this.doc.createElementNS(SVG_NS, "marker");
      marker.setAttribute("id", id);
      marker.setAttribute("viewBox", "0 0 10 10");
      marker.setAttribute("refX", "9");
      marker.setAttribute("refY", "5");
      marker.setAttribute("markerWidth", "6");
      marker.setAttribute("markerHeight", "6");
      marker.setAttribute("orient", "auto-start-reverse");
      const poly = this.doc.createElementNS(SVG_NS, "path");
      poly.setAttribute("d", "M 0 1 L 10 5 L 0 9 z");
      poly.setAttribute("fill", color);
      marker.appendChild(poly);
      defs.appendChild(marker);
    }
    svg.appendChild(defs);

    const stages = ["1 · FOUNDATIONS", "2 · CORE", "3 · SYSTEMS & AI", "4 · ADVANCED"];
    stages.forEach((label, idx) => {
      const txt = this.doc.createElementNS(SVG_NS, "text");
      txt.setAttribute("x", String(colX[idx] + 4));
      txt.setAttribute("y", "28");
      txt.setAttribute("class", "dag-stage-label");
      txt.textContent = label;
      svg.appendChild(txt);
    });

    const nodeMap = Object.fromEntries(solved.nodes.map((n) => [n.code, n]));

    // Draw prerequisite edges first
    for (const edge of solved.edges) {
      const from = nodeMap[edge.from];
      const to = nodeMap[edge.to];
      if (!from || !to) {
        continue;
      }
      const x1 = colX[from.col] + nodeW;
      const y1 = rowY[from.row] + nodeH / 2;
      const x2 = colX[to.col];
      const y2 = rowY[to.row] + nodeH / 2;
      const dx = Math.max(36, (x2 - x1) * 0.48);

      const path = this.doc.createElementNS(SVG_NS, "path");
      if (from.col === to.col) {
        const sx = colX[from.col] + nodeW / 2;
        const sy = rowY[from.row] + nodeH;
        const ex = colX[to.col] + nodeW / 2;
        const ey = rowY[to.row];
        path.setAttribute("d", `M ${sx} ${sy} C ${sx} ${sy + 18}, ${ex} ${ey - 18}, ${ex} ${ey - 2}`);
      } else {
        path.setAttribute("d", `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2 - 2} ${y2}`);
      }
      path.setAttribute("fill", "none");
      path.setAttribute(
        "class",
        edge.viaTransfer ? "dag-edge transfer" : edge.satisfied ? "dag-edge active" : "dag-edge muted"
      );
      path.setAttribute(
        "marker-end",
        edge.viaTransfer ? "url(#arrow-transfer)" : edge.satisfied ? "url(#arrow-active)" : "url(#arrow-muted)"
      );
      svg.appendChild(path);
    }

    const stateLabel = {
      COMPLETED: "Home Completed",
      TRANSFER_VERIFIED: "Verified Transfer",
      TRANSFER_CONDITIONAL: "Conditional / Gap",
      RESIDENCY_BLOCKED: "Residence Locked",
      UNLOCKED: "Unlocked Next",
      UNLOCKED_RESIDENCE: "Unlocked · Res.",
      LOCKED: "Prereq Locked",
    };

    // Draw interactive course nodes
    for (const node of solved.nodes) {
      const x = colX[node.col];
      const y = rowY[node.row];
      const g = this.doc.createElementNS(SVG_NS, "g");
      const isSelected = node.code === this.selectedCourseCode;
      g.setAttribute("class", `dag-node state-${node.nodeState.toLowerCase()}${isSelected ? " selected" : ""}`);
      g.setAttribute("tabindex", "0");
      g.setAttribute("role", "button");
      g.setAttribute("aria-label", `${node.code} ${node.title}, ${stateLabel[node.nodeState]}`);

      const rect = this.doc.createElementNS(SVG_NS, "rect");
      rect.setAttribute("x", String(x));
      rect.setAttribute("y", String(y));
      rect.setAttribute("width", String(nodeW));
      rect.setAttribute("height", String(nodeH));
      rect.setAttribute("rx", "8");

      const codeText = this.doc.createElementNS(SVG_NS, "text");
      codeText.setAttribute("x", String(x + 12));
      codeText.setAttribute("y", String(y + 22));
      codeText.setAttribute("class", "dag-code");
      codeText.textContent = `${node.code} · ${node.credits} cr`;

      const titleText = this.doc.createElementNS(SVG_NS, "text");
      titleText.setAttribute("x", String(x + 12));
      titleText.setAttribute("y", String(y + 42));
      titleText.setAttribute("class", "dag-title");
      titleText.textContent = node.title;

      const statusText = this.doc.createElementNS(SVG_NS, "text");
      statusText.setAttribute("x", String(x + 12));
      statusText.setAttribute("y", String(y + 60));
      statusText.setAttribute("class", "dag-status");
      statusText.textContent = node.transferEval
        ? `${stateLabel[node.nodeState]} (${node.transferEval.externalCode})`
        : stateLabel[node.nodeState];

      g.append(rect, codeText, titleText, statusText);
      const selectNode = () => {
        this.selectedCourseCode = node.code;
        this.renderDag(solved);
        this.renderInspector(solved);
      };
      g.addEventListener("click", selectNode);
      g.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          selectNode();
        }
      });
      svg.appendChild(g);
    }
  }

  renderInspector(solved) {
    const panel = this.doc.querySelector("#node-inspector");
    if (!panel) {
      return;
    }
    const node = solved.nodes.find((n) => n.code === this.selectedCourseCode) || solved.nodes[0];
    if (!node) {
      return;
    }
    panel.innerHTML = "";

    const head = this.doc.createElement("div");
    head.className = "inspector-head";
    const h3 = this.doc.createElement("h3");
    h3.textContent = `${node.code} — ${node.title} (${node.credits} US cr)`;
    const toggleBtn = this.doc.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "btn-secondary";
    toggleBtn.textContent = this.completedHome.includes(node.code) ? "Unmark Home Completed" : "Mark Home Completed";
    toggleBtn.addEventListener("click", () => this.toggleHomeCompleted(node.code));
    head.append(h3, toggleBtn);

    const meta = this.doc.createElement("p");
    meta.className = "inspector-meta";
    const prereqText = node.prerequisites.length ? node.prerequisites.join(", ") : "None";
    const missingText = node.missingPrereqs.length ? ` (Missing: ${node.missingPrereqs.join(", ")})` : " (All satisfied)";
    meta.textContent = `Stage: ${node.stage} · Lab required: ${node.hasLab ? "Yes" : "No"} · Prerequisites: ${prereqText}${missingText}`;

    const topics = this.doc.createElement("p");
    topics.className = "inspector-topics";
    topics.textContent = `Core syllabus topics: ${node.coreTopics.join(", ")}`;

    panel.append(head, meta, topics);

    if (node.transferEval) {
      const ev = node.transferEval;
      const box = this.doc.createElement("div");
      box.className = `inspector-eval status-${ev.status.toLowerCase()}`;
      const line1 = this.doc.createElement("strong");
      line1.textContent = `Staged Transfer: ${ev.externalCode} "${ev.externalTitle}" (${ev.incomingCredits} ${ev.creditSystem} → ${ev.convertedUsCredits} US cr) · ${ev.status.replaceAll("_", " ")}`;
      const line2 = this.doc.createElement("p");
      line2.textContent = ev.note;
      box.append(line1, line2);
      panel.append(box);
    }
  }

  renderStagedTable(solved) {
    const tbody = this.doc.querySelector("#staged-tbody");
    if (!tbody) {
      return;
    }
    tbody.innerHTML = "";
    if (!solved.evaluations.length) {
      const tr = this.doc.createElement("tr");
      const td = this.doc.createElement("td");
      td.colSpan = 5;
      td.className = "muted-empty";
      td.textContent = "No external transfer courses staged yet. Add one below or load a preset scenario.";
      tr.append(td);
      tbody.append(tr);
      return;
    }
    for (const ev of solved.evaluations) {
      const tr = this.doc.createElement("tr");
      const td1 = this.doc.createElement("td");
      td1.textContent = `${ev.externalCode} · ${ev.externalTitle}`;
      const td2 = this.doc.createElement("td");
      td2.className = "mono-cell";
      td2.textContent = ev.targetCode;
      const td3 = this.doc.createElement("td");
      td3.className = "mono-cell";
      td3.textContent = `${ev.incomingCredits} ${ev.creditSystem} → ${ev.creditedUs} cr`;
      const td4 = this.doc.createElement("td");
      const pill = this.doc.createElement("span");
      pill.className = `status-pill pill-${ev.status.toLowerCase()}`;
      pill.textContent = ev.status.replaceAll("_", " ");
      td4.append(pill);
      const td5 = this.doc.createElement("td");
      const rmBtn = this.doc.createElement("button");
      rmBtn.type = "button";
      rmBtn.className = "btn-text";
      rmBtn.textContent = "Remove";
      rmBtn.addEventListener("click", () => this.removeTransferCourse(ev.targetCode));
      td5.append(rmBtn);
      tr.append(td1, td2, td3, td4, td5);
      tbody.append(tr);
    }
  }

  renderPrivacyShield() {
    const preview = this.doc.querySelector("#peer-query-preview");
    if (preview) {
      preview.textContent = buildAnonymizedPeerPreview(this.stagedTransfers);
    }
    const blocked = this.doc.querySelector("#pii-blocked-summary");
    if (blocked) {
      blocked.textContent = `Blocked locally (0 bytes sent to peers): Name="${this.privateVault.studentAlias}", ID="${this.privateVault.studentId}", GPA="${this.privateVault.homeGpa}"`;
    }
  }

  renderPetitions() {
    const box = this.doc.querySelector("#petition-list");
    if (!box) {
      return;
    }
    box.innerHTML = "";
    if (!this.lockedPetitions.length) {
      const p = this.doc.createElement("p");
      p.className = "muted-empty";
      p.textContent = "No transfer petition locked yet. Review the staged courses and lock a signed local packet when ready.";
      box.append(p);
      return;
    }
    for (const pet of this.lockedPetitions) {
      const card = this.doc.createElement("div");
      card.className = "petition-receipt";
      const head = this.doc.createElement("div");
      head.className = "petition-head";
      const code = this.doc.createElement("code");
      code.textContent = pet.petitionId;
      const meta = this.doc.createElement("span");
      meta.textContent = `${pet.targetTerm} · ${pet.transferCredits} US cr`;
      head.append(code, meta);
      const digest = this.doc.createElement("p");
      digest.className = "mono-small";
      digest.textContent = `Digest: ${pet.digestSha}`;
      const note = this.doc.createElement("p");
      note.className = "muted-note";
      note.textContent = pet.note;
      card.append(head, digest, note);
      box.append(card);
    }
  }
}

export class App {
  static page = new CreditBridgePage();
}

if (typeof document !== "undefined") {
  App.page.mount();
}
