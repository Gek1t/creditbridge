// Northbridge Institute of Technology Registrar Portal UI + single exported App.page state.
// Every manual button/form and every website_* agent action calls the exact same methods.

import { CATALOG_BY_CODE, CATALOG_COURSES, INSTITUTION } from "./catalog-data.js";
import { evaluateCourseEquivalency } from "./equivalency-engine.js";

function simpleHashHex(text) {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`.toUpperCase();
}

export class RegistrarPage {
  constructor(doc = typeof document !== "undefined" ? document : null) {
    this.doc = doc;
    this.version = 1;
    this.activeTrack = "ALL";
    this.searchQuery = "";
    this.bookmarks = [
      { code: "CS 201", note: "Default sample bookmark for transfer lookup" },
    ];
    this.lastEvaluation = evaluateCourseEquivalency({
      incomingTitle: "Algorithms & Data Structures",
      creditSystem: "ECTS",
      incomingCredits: 8,
      hasLab: true,
      topics: ["trees", "hash tables", "graph traversal", "shortest paths", "dynamic programming", "asymptotic analysis"],
      targetCode: "CS 201",
    });
    this.advisories = [];
    this.latestAdvisory = null;
  }

  static catalogCodes() {
    return CATALOG_COURSES.map((c) => c.code);
  }

  static publicCatalogState() {
    return {
      institution: INSTITUTION.name,
      department: INSTITUTION.department,
      disclaimer: INSTITUTION.disclaimer,
      conversionRules: INSTITUTION.conversionRules,
      policies: INSTITUTION.policies,
      courseCount: CATALOG_COURSES.length,
      courses: CATALOG_COURSES.map((c) => ({
        code: c.code,
        title: c.title,
        level: c.level,
        track: c.track,
        usCredits: c.usCredits,
        ectsEquivalent: c.ectsEquivalent,
        hasLab: c.hasLab,
        minTransferGrade: c.minTransferGrade,
        prerequisites: [...c.prerequisites],
        requiredTopics: [...c.requiredTopics],
        termOffered: c.termOffered,
        inResidenceOnly: Boolean(c.inResidenceOnly),
      })),
    };
  }

  static factsIn(doc) {
    if (!doc) {
      return {
        pageUrl: "",
        officeHours: "Mon–Fri 09:00–16:30 EST (demo catalog schedule)",
        policyNote: INSTITUTION.policies.residencyRule,
      };
    }
    const pageUrl = doc.URL || "";
    const officeHours = doc.querySelector("#registrar-hours")?.textContent?.trim() || "Mon–Fri 09:00–16:30 EST";
    const policyNote = doc.querySelector("#residency-policy")?.textContent?.trim() || INSTITUTION.policies.residencyRule;
    return { pageUrl, officeHours, policyNote };
  }

  getState() {
    return {
      ...RegistrarPage.publicCatalogState(),
      pageFacts: RegistrarPage.factsIn(this.doc),
      version: this.version,
      bookmarks: this.bookmarks.map((b) => ({ ...b })),
      latestAdvisory: this.latestAdvisory ? { ...this.latestAdvisory } : null,
      lastEvaluationSummary: this.lastEvaluation?.ok
        ? {
            targetCode: this.lastEvaluation.bestMatch.targetCode,
            status: this.lastEvaluation.bestMatch.status,
            requiredCoveragePct: this.lastEvaluation.bestMatch.requiredCoveragePct,
            transferableUsCredits: this.lastEvaluation.bestMatch.transferableUsCredits,
          }
        : null,
    };
  }

  checkEquivalency(args, updateView = false) {
    const res = evaluateCourseEquivalency(args);
    if (res.ok && updateView) {
      this.lastEvaluation = res;
      this.renderEvaluation();
    }
    return res;
  }

  bookmarkCourse(codeRaw, noteRaw = "") {
    const code = String(codeRaw || "").trim().toUpperCase();
    const note = String(noteRaw || "").trim().slice(0, 140);
    if (!CATALOG_BY_CODE[code]) {
      return {
        ok: false,
        field: "courseCode",
        reason: `Unknown course code "${code}". Valid codes: ${RegistrarPage.catalogCodes().join(", ")}.`,
      };
    }
    const existing = this.bookmarks.find((b) => b.code === code);
    if (existing) {
      existing.note = note || existing.note;
    } else {
      this.bookmarks.push({ code, note: note || "Saved for transfer review" });
    }
    this.version += 1;
    this.clearRefusal("#advisory-error");
    this.renderBookmarks();
    this.renderCatalog();
    return {
      ok: true,
      bookmarked: code,
      version: this.version,
      bookmarks: this.bookmarks.map((b) => ({ ...b })),
    };
  }

  removeBookmark(codeRaw) {
    const code = String(codeRaw || "").trim().toUpperCase();
    const before = this.bookmarks.length;
    this.bookmarks = this.bookmarks.filter((b) => b.code !== code);
    if (this.bookmarks.length === before) {
      return { ok: false, field: "courseCode", reason: `${code} is not currently bookmarked.` };
    }
    this.version += 1;
    this.renderBookmarks();
    this.renderCatalog();
    return {
      ok: true,
      removed: code,
      version: this.version,
      bookmarks: this.bookmarks.map((b) => ({ ...b })),
    };
  }

  checkAdvisoryLetter(args) {
    const courseCode = String(args?.courseCode || "").trim().toUpperCase();
    const externalTitle = String(args?.externalTitle || "").trim();
    const creditSystem = String(args?.creditSystem || "ECTS").trim().toUpperCase();
    const incomingCredits = Number(args?.incomingCredits ?? 6);
    const expectedVersion = args?.expectedVersion;

    if (!CATALOG_BY_CODE[courseCode]) {
      return {
        ok: false,
        field: "courseCode",
        reason: `Unknown Northbridge course code "${courseCode}". Choose from ${RegistrarPage.catalogCodes().join(", ")}.`,
      };
    }
    if (!externalTitle || externalTitle.length < 2) {
      return {
        ok: false,
        field: "externalTitle",
        reason: "External course title must be at least 2 characters.",
      };
    }
    if (!INSTITUTION.conversionRules[creditSystem]) {
      return {
        ok: false,
        field: "creditSystem",
        reason: `Unsupported credit system "${creditSystem}".`,
      };
    }
    if (!Number.isFinite(incomingCredits) || incomingCredits <= 0 || incomingCredits > 60) {
      return {
        ok: false,
        field: "incomingCredits",
        reason: "Incoming credits must be between 0.5 and 60.",
      };
    }
    if (typeof expectedVersion === "number" && expectedVersion !== this.version) {
      return {
        ok: false,
        field: "expectedVersion",
        reason: `Page state changed (expected version ${expectedVersion}, current version ${this.version}). Refresh the catalog state and try again.`,
      };
    }

    const course = CATALOG_BY_CODE[courseCode];
    return {
      ok: true,
      courseCode,
      targetTitle: course.title,
      targetUsCredits: course.usCredits,
      externalTitle,
      creditSystem,
      incomingCredits,
      minTransferGrade: course.minTransferGrade,
      inResidenceOnly: Boolean(course.inResidenceOnly),
    };
  }

  issueAdvisoryLetter(args) {
    const check = this.checkAdvisoryLetter(args);
    if (!check.ok) {
      return check;
    }
    const timestamp = new Date().toISOString();
    const payload = `${check.courseCode}|${check.externalTitle}|${check.creditSystem}|${check.incomingCredits}|${timestamp}`;
    const refId = `NIT-ADV-${simpleHashHex(payload).slice(0, 10)}`;
    const record = {
      ok: true,
      referenceId: refId,
      issuedAt: timestamp,
      institution: INSTITUTION.name,
      targetCourse: `${check.courseCode} — ${check.targetTitle}`,
      externalCourse: check.externalTitle,
      creditInput: `${check.incomingCredits} ${check.creditSystem}`,
      minimumGradeRequired: check.minTransferGrade,
      binding: false,
      note: check.inResidenceOnly
        ? "Non-binding notice: target course is restricted to in-residence enrollment."
        : "Non-binding preliminary articulation summary generated in browser memory (demo only; official transcript review required upon enrollment).",
    };
    this.advisories.unshift(record);
    this.latestAdvisory = record;
    this.version += 1;
    this.clearRefusal("#advisory-error");
    this.renderAdvisories();
    return { ...record, version: this.version };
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
    this.populateSelects();
    this.bindEvents();
    this.renderCatalog();
    this.renderBookmarks();
    this.renderEvaluation();
    this.renderAdvisories();
  }

  populateSelects() {
    const evalSelect = this.doc.querySelector("#eval-target");
    const advSelect = this.doc.querySelector("#adv-course");
    if (evalSelect) {
      evalSelect.innerHTML = `<option value="">Auto-match best Northbridge course</option>` +
        CATALOG_COURSES.map((c) => `<option value="${c.code}">${c.code} — ${c.title} (${c.usCredits} cr)</option>`).join("");
    }
    if (advSelect) {
      advSelect.innerHTML = CATALOG_COURSES.map(
        (c) => `<option value="${c.code}">${c.code} — ${c.title}</option>`
      ).join("");
      advSelect.value = "CS 201";
    }
  }

  bindEvents() {
    const searchInput = this.doc.querySelector("#catalog-search");
    if (searchInput) {
      searchInput.addEventListener("input", () => {
        this.searchQuery = searchInput.value.trim().toLowerCase();
        this.renderCatalog();
      });
    }

    const trackButtons = this.doc.querySelectorAll("[data-track]");
    for (const btn of trackButtons) {
      btn.addEventListener("click", () => {
        this.activeTrack = btn.dataset.track || "ALL";
        for (const other of trackButtons) {
          other.classList.toggle("active", other === btn);
          other.setAttribute("aria-pressed", String(other === btn));
        }
        this.renderCatalog();
      });
    }

    const evalForm = this.doc.querySelector("#equivalency-form");
    if (evalForm) {
      evalForm.addEventListener("submit", (event) => {
        event.preventDefault();
        const err = this.doc.querySelector("#eval-error");
        const res = this.checkEquivalency(
          {
            incomingTitle: this.doc.querySelector("#eval-title")?.value,
            creditSystem: this.doc.querySelector("#eval-system")?.value,
            incomingCredits: Number(this.doc.querySelector("#eval-credits")?.value),
            hasLab: Boolean(this.doc.querySelector("#eval-lab")?.checked),
            topics: this.doc.querySelector("#eval-topics")?.value,
            targetCode: this.doc.querySelector("#eval-target")?.value || undefined,
          },
          true
        );
        if (!res.ok && err) {
          err.textContent = res.reason;
          err.hidden = false;
        } else if (err) {
          err.hidden = true;
        }
      });
    }

    const advForm = this.doc.querySelector("#advisory-form");
    if (advForm) {
      advForm.addEventListener("submit", (event) => {
        event.preventDefault();
        const err = this.doc.querySelector("#advisory-error");
        const res = this.issueAdvisoryLetter({
          courseCode: this.doc.querySelector("#adv-course")?.value,
          externalTitle: this.doc.querySelector("#adv-external")?.value,
          creditSystem: this.doc.querySelector("#adv-system")?.value,
          incomingCredits: Number(this.doc.querySelector("#adv-credits")?.value),
          expectedVersion: this.version,
        });
        if (!res.ok && err) {
          err.textContent = res.reason;
          err.hidden = false;
        }
      });
    }
  }

  renderCatalog() {
    if (!this.doc) {
      return;
    }
    const grid = this.doc.querySelector("#catalog-grid");
    if (!grid) {
      return;
    }
    const bookmarkedCodes = new Set(this.bookmarks.map((b) => b.code));
    const filtered = CATALOG_COURSES.filter((c) => {
      if (this.activeTrack !== "ALL" && c.track !== this.activeTrack) {
        return false;
      }
      if (!this.searchQuery) {
        return true;
      }
      const hay = `${c.code} ${c.title} ${c.track} ${c.requiredTopics.join(" ")} ${c.summary}`.toLowerCase();
      return hay.includes(this.searchQuery);
    });

    grid.innerHTML = "";
    for (const c of filtered) {
      const card = this.doc.createElement("article");
      card.className = "course-card";
      const isSaved = bookmarkedCodes.has(c.code);

      const top = this.doc.createElement("div");
      top.className = "course-card-head";
      const codeEl = this.doc.createElement("span");
      codeEl.className = "course-code";
      codeEl.textContent = c.code;
      const metaEl = this.doc.createElement("span");
      metaEl.className = "course-credits";
      metaEl.textContent = `${c.usCredits} US cr · ${c.ectsEquivalent} ECTS${c.hasLab ? " · Lab" : ""}`;
      top.append(codeEl, metaEl);

      const title = this.doc.createElement("h3");
      title.textContent = c.title;

      const summary = this.doc.createElement("p");
      summary.className = "course-summary";
      summary.textContent = c.summary;

      const topics = this.doc.createElement("div");
      topics.className = "topic-list";
      for (const t of c.requiredTopics) {
        const tag = this.doc.createElement("span");
        tag.className = "topic-chip";
        tag.textContent = t;
        topics.append(tag);
      }

      const foot = this.doc.createElement("div");
      foot.className = "course-foot";
      const req = this.doc.createElement("span");
      req.className = "course-meta-note";
      req.textContent = c.inResidenceOnly
        ? "In-residence only"
        : `Min grade ${c.minTransferGrade} · Prereq: ${c.prerequisites.length ? c.prerequisites.join(", ") : "None"}`;

      const btn = this.doc.createElement("button");
      btn.type = "button";
      btn.className = isSaved ? "btn-secondary saved" : "btn-secondary";
      btn.textContent = isSaved ? "Bookmarked" : "Bookmark";
      btn.addEventListener("click", () => {
        if (bookmarkedCodes.has(c.code)) {
          this.removeBookmark(c.code);
        } else {
          this.bookmarkCourse(c.code, "Bookmarked from catalog");
        }
      });

      foot.append(req, btn);
      card.append(top, title, summary, topics, foot);
      grid.append(card);
    }
  }

  renderBookmarks() {
    if (!this.doc) {
      return;
    }
    const list = this.doc.querySelector("#bookmark-list");
    const count = this.doc.querySelector("#bookmark-count");
    if (count) {
      count.textContent = String(this.bookmarks.length);
    }
    if (!list) {
      return;
    }
    list.innerHTML = "";
    if (!this.bookmarks.length) {
      const li = this.doc.createElement("li");
      li.className = "muted-empty";
      li.textContent = "No courses bookmarked yet.";
      list.append(li);
      return;
    }
    for (const item of this.bookmarks) {
      const course = CATALOG_BY_CODE[item.code];
      const li = this.doc.createElement("li");
      li.className = "bookmark-item";
      const label = this.doc.createElement("span");
      label.textContent = `${item.code} — ${course ? course.title : ""}`;
      const rmBtn = this.doc.createElement("button");
      rmBtn.type = "button";
      rmBtn.className = "btn-text";
      rmBtn.textContent = "Remove";
      rmBtn.addEventListener("click", () => this.removeBookmark(item.code));
      li.append(label, rmBtn);
      list.append(li);
    }
  }

  renderEvaluation() {
    if (!this.doc) {
      return;
    }
    const panel = this.doc.querySelector("#eval-result");
    if (!panel || !this.lastEvaluation?.ok) {
      return;
    }
    const m = this.lastEvaluation.bestMatch;
    const conv = this.lastEvaluation.conversion;
    const badgeClass =
      m.status === "DIRECT_EQUIVALENT"
        ? "badge-ok"
        : m.status === "CONDITIONAL_LAB_GAP" || m.status === "PARTIAL_ELECTIVE"
          ? "badge-warn"
          : "badge-bad";
    panel.innerHTML = "";

    const head = this.doc.createElement("div");
    head.className = "eval-head";
    const badge = this.doc.createElement("span");
    badge.className = `status-badge ${badgeClass}`;
    badge.textContent = m.status.replaceAll("_", " ");
    const target = this.doc.createElement("strong");
    target.textContent = `${m.targetCode} · ${m.targetTitle}`;
    head.append(badge, target);

    const metrics = this.doc.createElement("p");
    metrics.className = "eval-metrics";
    metrics.textContent = `Converted: ${conv.inputCredits} ${conv.creditSystem} → ${conv.convertedUsCredits} US cr · Topic overlap: ${m.requiredCoveragePct}% · Transferable: ${m.transferableUsCredits} US cr`;

    const expl = this.doc.createElement("p");
    expl.textContent = m.explanation;

    const missing = this.doc.createElement("p");
    missing.className = "eval-missing";
    missing.textContent = m.missingRequired.length
      ? `Missing core topics: ${m.missingRequired.join(", ")}`
      : "All core required syllabus topics verified.";

    panel.append(head, metrics, expl, missing);
  }

  renderAdvisories() {
    if (!this.doc) {
      return;
    }
    const box = this.doc.querySelector("#advisory-list");
    if (!box) {
      return;
    }
    box.innerHTML = "";
    if (!this.advisories.length) {
      const p = this.doc.createElement("p");
      p.className = "muted-empty";
      p.textContent = "No advisory summaries issued in this session yet.";
      box.append(p);
      return;
    }
    for (const adv of this.advisories) {
      const card = this.doc.createElement("div");
      card.className = "advisory-receipt";
      const code = this.doc.createElement("code");
      code.textContent = adv.referenceId;
      const line = this.doc.createElement("p");
      line.textContent = `${adv.externalCourse} (${adv.creditInput}) → ${adv.targetCourse} · Min grade ${adv.minimumGradeRequired}`;
      const note = this.doc.createElement("p");
      note.className = "muted-note";
      note.textContent = adv.note;
      card.append(code, line, note);
      box.append(card);
    }
  }
}

export class App {
  static page = new RegistrarPage();
}

if (typeof document !== "undefined") {
  App.page.mount();
}
