// Registers CreditBridge Workbench operations with the browser agent runtime.
import { App, CreditBridgePage } from "./js/app.js";

class SiteActions {
  static registerActions(actions) {
    actions.register(SiteActions.getTransferStateAction());
    actions.register(SiteActions.evaluateTransferPlanAction());
    actions.register(SiteActions.stageTransferCourseAction());
    actions.register(SiteActions.unstageTransferCourseAction());
    actions.register(SiteActions.undoLastChangeAction());
    actions.register(SiteActions.lockTransferPetitionAction());
  }

  static getTransferStateAction() {
    return {
      name: "get_transfer_state",
      description: "Read the home degree curriculum blueprint, completed home courses, currently staged transfer courses, credit-audit summary, unlocked next courses, partner university links, anonymized peer query preview, latest locked petition, and current plan version. Excludes private student PII. Call before answering degree/transfer questions, and again in each turn that needs the latest version.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: () => App.page.getState(),
    };
  }

  static evaluateTransferPlanAction() {
    return {
      name: "evaluate_transfer_plan",
      description: "Run the deterministic prerequisite DAG solver and credit-transfer audit over the current home transcript and staged transfer courses without changing anything on the page. Returns per-course verification verdicts, missing topics, lab gaps, residency blocks, and unlocked downstream courses.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: () => App.page.evaluatePlan(),
    };
  }

  static stageTransferCourseAction() {
    return {
      name: "stage_transfer_course",
      description: "Call only when the visitor asks to add or update an external transfer course on the visible prerequisite DAG. Checks credit conversion, syllabus topic overlap, lab parity and residency rules, updates the DAG, pushes an undo snapshot, and returns the updated plan version.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["targetCode", "externalCode", "externalTitle", "creditSystem", "incomingCredits", "topics"],
        properties: {
          targetCode: {
            type: "string",
            enum: CreditBridgePage.courseCodes(),
            description: "Target home curriculum course code from website_get_transfer_state.",
          },
          externalCode: {
            type: "string",
            minLength: 2,
            maxLength: 24,
            description: "External course code (e.g. DB-302).",
          },
          externalTitle: {
            type: "string",
            minLength: 2,
            maxLength: 120,
            description: "External course title (never include student names or IDs).",
          },
          creditSystem: {
            type: "string",
            enum: ["ECTS", "US_SEMESTER", "UK_CATS", "QUARTER"],
            description: "External credit scale.",
          },
          incomingCredits: {
            type: "number",
            minimum: 0.5,
            maximum: 60,
            description: "External credit value.",
          },
          hasLab: {
            type: "boolean",
            default: true,
            description: "Whether the external course includes a graded lab component.",
          },
          topics: {
            type: "array",
            minItems: 1,
            maxItems: 20,
            items: { type: "string", minLength: 1, maxLength: 60 },
            description: "Core syllabus topic keywords from the external course.",
          },
        },
      },
      execute: (args) => App.page.stageTransferCourse(args),
    };
  }

  static unstageTransferCourseAction() {
    return {
      name: "unstage_transfer_course",
      description: "Call only when the visitor asks to take a staged transfer course off the draft blueprint (reversible via website_undo_last_change). Updates the DAG, pushes an undo snapshot, and returns the updated plan version.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["targetCode"],
        properties: {
          targetCode: {
            type: "string",
            enum: CreditBridgePage.courseCodes(),
            description: "Target course code currently staged in website_get_transfer_state.",
          },
        },
      },
      execute: (args) => App.page.removeTransferCourse(args.targetCode),
    };
  }

  static undoLastChangeAction() {
    return {
      name: "undo_last_change",
      description: "Call only when the visitor asks to undo or revert the most recent change to the transfer blueprint. Restores the previous snapshot from the undo stack and returns the updated version.",
      effect: "write",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: () => App.page.undoLastChange(),
    };
  }

  static lockTransferPetitionAction() {
    return {
      name: "lock_transfer_petition",
      description: "Lock and stamp the currently staged transfer plan into a signed browser-local petition packet for a target enrollment term. In the turn you call it, first call website_get_transfer_state and pass its latest version as expectedVersion. The browser asks the visitor to confirm first. Private receipt codes are returned via sly_data only and never shown to the model.",
      effect: "irreversible",
      slyData: {
        reads: ["student_id_token"],
        writes: ["petition_receipt_code"],
      },
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["targetTerm", "expectedVersion"],
        properties: {
          targetTerm: {
            type: "string",
            minLength: 3,
            maxLength: 40,
            default: "Fall 2027",
            description: "Target enrollment term (e.g., Fall 2027).",
          },
          expectedVersion: {
            type: "integer",
            minimum: 1,
            description: "Latest plan version returned in this turn by website_get_transfer_state or a write action.",
          },
        },
      },
      execute: (args, context) => App.page.lockTransferPetition(args, context?.slyData || {}),
    };
  }
}

export const registerActions = SiteActions.registerActions;
