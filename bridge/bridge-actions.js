import { DeskData } from "../js/desk-data.js";
import { DeskPage } from "../js/desk-page.js";
import { DeskPolicies } from "../js/desk-policies.js";
import { RiskEngine } from "../js/risk-engine.js";

/**
 * Public read-only actions shared cross-origin with any Open Agentic Website via action-bridge.html.
 * Only exposes public catalog/policy/math calculations — zero user session state or private data.
 */
class BridgeActions {
  static CALLERS = ["*"];

  static registerActions(actions) {
    actions.register({
      name: "get_desk_state",
      description:
        "Read PerpRisk Desk's public instrument catalog (mark prices, leverage limits, MMR, 8h funding, taker fees), limits, and unsupported list.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.CALLERS,
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => DeskPage.publicCatalog(),
    });

    actions.register({
      name: "get_risk_policies",
      description: "Read PerpRisk Desk's published risk policies from policies.html.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.CALLERS,
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => DeskPolicies.read(),
    });

    actions.register({
      name: "simulate_perp_stress",
      description: "Run deterministic liquidation, funding carry, and shock stress calculations.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.CALLERS,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["instrumentId", "side", "collateralUsd", "leverage"],
        properties: {
          instrumentId: { type: "string", enum: DeskData.INSTRUMENTS.map((i) => i.id), description: "Instrument id." },
          side: { type: "string", enum: ["long", "short"], description: "Position side." },
          collateralUsd: { type: "number", minimum: 50, maximum: 250000, description: "Collateral in USD." },
          leverage: { type: "number", minimum: 1, maximum: 20, description: "Leverage multiplier." },
        },
      },
      execute: (args) => RiskEngine.simulatePerpStress(args),
    });

    actions.register({
      name: "size_prediction_bet",
      description: "Compute binary prediction market edge and fractional Kelly stake sizing in USD.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.CALLERS,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["instrumentId", "trueProbPct", "bankrollUsd"],
        properties: {
          instrumentId: {
            type: "string",
            enum: DeskData.INSTRUMENTS.filter((i) => i.category === "prediction").map((i) => i.id),
            description: "Prediction contract id.",
          },
          trueProbPct: { type: "number", minimum: 1, maximum: 99, description: "Estimated true YES probability (%)." },
          bankrollUsd: { type: "number", minimum: 50, maximum: 250000, description: "Bankroll in USD." },
          kellyFraction: { type: "number", minimum: 0.1, maximum: 1.0, description: "Fractional Kelly multiplier." },
        },
      },
      execute: (args) => RiskEngine.sizePredictionBet(args),
    });
  }
}

export const registerActions = BridgeActions.registerActions;
