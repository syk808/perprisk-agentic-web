import { App } from "./js/app.js";
import { DeskData } from "./js/desk-data.js";
import { DeskPolicies } from "./js/desk-policies.js";

/**
 * Registers PerpRisk Desk operations as grounded website_* tools for the Open Agentic Web runtime.
 */
class SiteActions {
  static registerActions(actions) {
    actions.register(SiteActions.readStateAction());
    actions.register(SiteActions.readPoliciesAction());
    actions.register(SiteActions.simulateStressAction());
    actions.register(SiteActions.sizePredictionAction());
    actions.register(SiteActions.fillTicketAction());
    actions.register(SiteActions.lookUpTicketAction());
    actions.register(SiteActions.commitPaperHedgeAction());
    actions.register(SiteActions.cancelPaperHedgeAction());
  }

  static instrumentIds() {
    return DeskData.INSTRUMENTS.map((i) => i.id);
  }

  static predictionIds() {
    return DeskData.INSTRUMENTS.filter((i) => i.category === "prediction").map((i) => i.id);
  }

  static readStateAction() {
    return {
      name: "get_desk_state",
      description:
        "Read the supported derivatives, options, and prediction-market instruments (mark prices, leverage limits, MMR, 8h funding, taker fees), limits, unsupported operations list, current draft ticket, latest stress/Kelly outputs, and active paper tickets summary. Call whenever fresh page state is needed.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.readState(),
    };
  }

  static readPoliciesAction() {
    return {
      name: "get_risk_policies",
      description:
        "Read policies.html covering leverage caps, maintenance margin ratios, simulated paper close fees, and non-custodial boundaries.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => DeskPolicies.read(),
    };
  }

  static simulateStressAction() {
    return {
      name: "simulate_perp_stress",
      description:
        "Run a deterministic liquidation, 8h funding carry, and 10%/20%/35% adverse shock stress test for a perpetual or collar instrument. Pure read; returns ok:false with reason on invalid inputs.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["instrumentId", "side", "collateralUsd", "leverage"],
        properties: {
          instrumentId: { type: "string", enum: SiteActions.instrumentIds(), description: "Instrument id from website_get_desk_state." },
          side: { type: "string", enum: ["long", "short"], description: "Position side." },
          collateralUsd: { type: "number", minimum: 50, maximum: 250000, description: "Collateral in USD." },
          leverage: { type: "number", minimum: 1, maximum: 20, description: "Leverage multiplier." },
        },
      },
      execute: (args) => App.page.simulatePerpStress(args),
    };
  }

  static sizePredictionAction() {
    return {
      name: "size_prediction_bet",
      description:
        "Compute binary prediction market edge, full Kelly, and fractional Kelly stake sizing in USD for a prediction contract.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["instrumentId", "trueProbPct", "bankrollUsd"],
        properties: {
          instrumentId: { type: "string", enum: SiteActions.predictionIds(), description: "Prediction market contract id." },
          trueProbPct: { type: "number", minimum: 1, maximum: 99, description: "Visitor's estimated true YES probability (1-99%)." },
          bankrollUsd: { type: "number", minimum: 50, maximum: 250000, description: "Total bankroll in USD." },
          kellyFraction: { type: "number", minimum: 0.1, maximum: 1.0, description: "Fractional Kelly multiplier (default 0.25)." },
        },
      },
      execute: (args) => App.page.sizePredictionBet(args),
    };
  }

  static fillTicketAction() {
    return {
      name: "fill_risk_ticket",
      description:
        "Populate the Paper Hedge Risk Ticket form on the page so the visitor can inspect and commit manually. Call this ONLY when the visitor asks to fill or prefill the form. Reversible write; does NOT commit a ticket.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["instrumentId", "side", "collateralUsd", "leverage", "strategy"],
        properties: {
          instrumentId: { type: "string", enum: SiteActions.instrumentIds(), description: "Instrument id." },
          side: { type: "string", enum: ["long", "short"], description: "Position side." },
          collateralUsd: { type: "number", minimum: 50, maximum: 250000, description: "Collateral USD." },
          leverage: { type: "number", minimum: 1, maximum: 20, description: "Leverage multiplier." },
          strategy: { type: "string", enum: DeskData.HEDGE_STRATEGIES.slice(), description: "Risk strategy tag." },
          note: { type: "string", maxLength: 240, description: "Optional risk note." },
        },
      },
      execute: (args) => App.page.fillTicketDraft(args),
    };
  }

  static lookUpTicketAction() {
    return {
      name: "look_up_ticket",
      description:
        "Find an existing simulated paper ticket by code and trader label, returning its status and exact simulated closeFeeUsd.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["code", "traderName"],
        properties: {
          code: { type: "string", maxLength: 12, description: "Ticket code such as PRD-8K2M." },
          traderName: { type: "string", maxLength: 60, description: "Trader label on the ticket." },
        },
      },
      execute: (args) => App.page.lookUpTicket(args.code, args.traderName),
    };
  }

  static commitPaperHedgeAction() {
    return {
      name: "commit_paper_hedge",
      description:
        "Commit a simulated paper risk hedge ticket in this session. Call website_get_risk_policies first in the same turn. The browser asks the visitor to confirm before execution.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["instrumentId", "side", "collateralUsd", "leverage", "strategy", "traderName"],
        properties: {
          instrumentId: { type: "string", enum: SiteActions.instrumentIds(), description: "Instrument id." },
          side: { type: "string", enum: ["long", "short"], description: "Position side." },
          collateralUsd: { type: "number", minimum: 50, maximum: 250000, description: "Collateral USD." },
          leverage: { type: "number", minimum: 1, maximum: 20, description: "Leverage multiplier." },
          strategy: { type: "string", enum: DeskData.HEDGE_STRATEGIES.slice(), description: "Risk strategy tag." },
          traderName: { type: "string", minLength: 1, maxLength: 60, description: "Trader label given by the visitor." },
          note: { type: "string", maxLength: 240, description: "Optional risk note." },
        },
      },
      execute: (args) => App.page.commitPaperHedge(args),
    };
  }

  static cancelPaperHedgeAction() {
    return {
      name: "cancel_paper_hedge",
      description:
        "Cancel an active simulated paper ticket and record its simulated close fee. Must call website_look_up_ticket first in the same turn and pass closeFeeUsd as expectedCloseFeeUsd. Browser asks the visitor to confirm.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["code", "traderName", "expectedCloseFeeUsd"],
        properties: {
          code: { type: "string", minLength: 1, maxLength: 12, description: "Ticket code." },
          traderName: { type: "string", minLength: 1, maxLength: 60, description: "Trader label." },
          expectedCloseFeeUsd: { type: "number", minimum: 0, maximum: 100000, description: "Exact closeFeeUsd from website_look_up_ticket." },
        },
      },
      execute: (args) => App.page.cancelPaperHedge(args.code, args.traderName, args.expectedCloseFeeUsd),
    };
  }
}

export const registerActions = SiteActions.registerActions;
