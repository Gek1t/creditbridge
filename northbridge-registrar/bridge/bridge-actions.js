// Shared cross-origin read actions exposed by Northbridge Registrar to any Open Agentic Website.
// Runs in a hidden iframe on Northbridge's own origin; accesses ONLY public catalog data and
// deterministic articulation rules (zero visitor bookmarks or private state).

import { CATALOG_COURSES } from "../js/catalog-data.js";
import { evaluateCourseEquivalency } from "../js/equivalency-engine.js";
import { RegistrarPage } from "../js/app.js";
import { trustedHtml } from "../runtime/trusted-types.js";

class BridgeActions {
  // Public institutional catalog & deterministic articulation rules contain zero private data.
  static EVERY_SITE = ["*"];

  static PAGE = new URL("../index.html", import.meta.url).href;

  static registerActions(actions) {
    actions.register(BridgeActions.getCatalogStateAction());
    actions.register(BridgeActions.checkEquivalencyAction());
  }

  static getCatalogStateAction() {
    return {
      name: "get_catalog_state",
      description: "Read the public Northbridge Institute of Technology CS/AI course catalog (codes, credits, lab requirements, prerequisites, core syllabus topics), credit conversion formulas, articulation policies and office hours. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: BridgeActions.readCatalogState,
    };
  }

  static async readCatalogState() {
    let pageFacts = RegistrarPage.factsIn(null);
    if (typeof DOMParser !== "undefined") {
      try {
        const page = await BridgeActions.readPage(BridgeActions.PAGE);
        pageFacts = RegistrarPage.factsIn(page);
      } catch (_err) {
        pageFacts = RegistrarPage.factsIn(null);
      }
    }
    return {
      ...RegistrarPage.publicCatalogState(),
      pageFacts,
    };
  }

  static checkEquivalencyAction() {
    return {
      name: "check_course_equivalency",
      description: "Deterministically evaluate whether an external university course matches a Northbridge course using credit conversion, core syllabus topic overlap, lab parity and residency rules. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["incomingTitle", "creditSystem", "incomingCredits", "topics"],
        properties: {
          incomingTitle: {
            type: "string",
            minLength: 2,
            maxLength: 120,
            description: "External course title (anonymized; never include student identity).",
          },
          creditSystem: {
            type: "string",
            enum: ["ECTS", "US_SEMESTER", "UK_CATS", "QUARTER"],
            description: "External credit system.",
          },
          incomingCredits: {
            type: "number",
            minimum: 0.5,
            maximum: 60,
            description: "Credit value in the external system.",
          },
          topics: {
            type: "array",
            minItems: 1,
            maxItems: 20,
            items: { type: "string", minLength: 1, maxLength: 60 },
            description: "Core syllabus topic keywords from the external course.",
          },
          hasLab: {
            type: "boolean",
            default: true,
            description: "Whether the external course includes a graded lab component.",
          },
          targetCode: {
            type: "string",
            enum: CATALOG_COURSES.map((c) => c.code),
            description: "Optional specific Northbridge course code to evaluate against.",
          },
        },
      },
      execute: (args) => evaluateCourseEquivalency(args),
    };
  }

  static async readPage(url) {
    if (typeof DOMParser === "undefined") {
      throw new Error("Reading the site's page needs a browser.");
    }
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`The site's page answered ${response.status}.`);
    }
    const page = new DOMParser().parseFromString(trustedHtml(await response.text()), "text/html");
    const base = page.createElement("base");
    base.href = url;
    page.head.prepend(base);
    return page;
  }
}

export const registerActions = BridgeActions.registerActions;
