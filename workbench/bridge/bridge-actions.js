// Public read-only bridge action exposed by CreditBridge Workbench to any Open Agentic Website.
// Exposes ONLY the public degree blueprint and credit-conversion rules (never student transcripts,
// GPA, student IDs, staged drafts, or locked petitions).

import { CreditBridgePage } from "../js/app.js";

class BridgeActions {
  static EVERY_SITE = ["*"];

  static registerActions(actions) {
    actions.register({
      name: "get_transfer_state",
      description: "Read the public CreditBridge CS/AI degree blueprint (12 courses, prerequisite edges, credit limits, and credit-conversion formulas). Contains no student transcript or personal data. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: () => ({
        ...CreditBridgePage.publicBlueprintState(),
        scope: "public-blueprint-only",
      }),
    });
  }
}

export const registerActions = BridgeActions.registerActions;
