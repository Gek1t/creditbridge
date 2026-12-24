// Registers Northbridge Registrar operations with the browser agent runtime.
import { App, RegistrarPage } from "./js/app.js";

class SiteActions {
  static registerActions(actions) {
    actions.register(SiteActions.getCatalogStateAction());
    actions.register(SiteActions.checkEquivalencyAction());
    actions.register(SiteActions.bookmarkCourseAction());
    actions.register(SiteActions.issueAdvisoryLetterAction());
  }

  static getCatalogStateAction() {
    return {
      name: "get_catalog_state",
      description: "Read the Northbridge Institute of Technology CS/AI course catalog (codes, credits, lab requirements, prerequisites, core syllabus topics), credit conversion formulas, articulation policies, office hours, current bookmarks and state version. Call before answering catalog or policy questions, and again in each turn that needs the latest version.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: () => App.page.getState(),
    };
  }

  static checkEquivalencyAction() {
    return {
      name: "check_course_equivalency",
      description: "Deterministically evaluate whether an external university course matches a Northbridge course based on credit system conversion, required syllabus topic overlap, lab parity and residency rules. Changes nothing on the page. Call whenever asked to verify course equivalency or credit transfer.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["incomingTitle", "creditSystem", "incomingCredits", "topics"],
        properties: {
          incomingTitle: {
            type: "string",
            minLength: 2,
            maxLength: 120,
            description: "Title of the external course (never include student names or IDs).",
          },
          creditSystem: {
            type: "string",
            enum: ["ECTS", "US_SEMESTER", "UK_CATS", "QUARTER"],
            description: "Credit system of the external course.",
          },
          incomingCredits: {
            type: "number",
            minimum: 0.5,
            maximum: 60,
            description: "Credit value in the external credit system.",
          },
          topics: {
            type: "array",
            minItems: 1,
            maxItems: 20,
            items: { type: "string", minLength: 1, maxLength: 60 },
            description: "List of core syllabus topic keywords from the external course.",
          },
          hasLab: {
            type: "boolean",
            default: true,
            description: "Whether the external course includes a graded programming or hardware lab.",
          },
          targetCode: {
            type: "string",
            enum: RegistrarPage.catalogCodes(),
            description: "Optional specific Northbridge course code to check against; omit to find top 3 matches.",
          },
        },
      },
      execute: (args) => App.page.checkEquivalency(args, false),
    };
  }

  static bookmarkCourseAction() {
    return {
      name: "bookmark_course",
      description: "Call only when the visitor asks to bookmark or save a Northbridge course on this page. Adds the course to the visible bookmark list and returns the updated version.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["courseCode"],
        properties: {
          courseCode: {
            type: "string",
            enum: RegistrarPage.catalogCodes(),
            description: "Northbridge course code from website_get_catalog_state.",
          },
          note: {
            type: "string",
            maxLength: 140,
            description: "Optional short note for this bookmark.",
          },
        },
      },
      execute: (args) => App.page.bookmarkCourse(args.courseCode, args.note),
    };
  }

  static issueAdvisoryLetterAction() {
    return {
      name: "issue_advisory_letter",
      description: "Issue a non-binding preliminary transfer advisory receipt on this page for a target Northbridge course and external course. In the turn you call it, first call website_get_catalog_state and pass its latest version as expectedVersion. The browser asks the visitor to confirm before issuing.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["courseCode", "externalTitle", "creditSystem", "incomingCredits", "expectedVersion"],
        properties: {
          courseCode: {
            type: "string",
            enum: RegistrarPage.catalogCodes(),
            description: "Target Northbridge course code from website_get_catalog_state.",
          },
          externalTitle: {
            type: "string",
            minLength: 2,
            maxLength: 120,
            description: "External course title from the visitor.",
          },
          creditSystem: {
            type: "string",
            enum: ["ECTS", "US_SEMESTER", "UK_CATS", "QUARTER"],
            description: "Credit system of the external course.",
          },
          incomingCredits: {
            type: "number",
            minimum: 0.5,
            maximum: 60,
            description: "Credit count in the external system.",
          },
          expectedVersion: {
            type: "integer",
            minimum: 1,
            description: "Latest state version returned in this turn by website_get_catalog_state or website_bookmark_course.",
          },
        },
      },
      execute: (args) => App.page.issueAdvisoryLetter(args),
    };
  }
}

export const registerActions = SiteActions.registerActions;
