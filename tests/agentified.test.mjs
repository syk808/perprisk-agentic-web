import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DeskData } from "../js/desk-data.js";
import { RiskEngine } from "../js/risk-engine.js";
import { DeskPage } from "../js/desk-page.js";
import { App } from "../js/app.js";
import { AssistantMount } from "../site.js";
import { registerActions as registerSiteActions } from "../site-actions.js";
import { registerActions as registerBridgeActions } from "../bridge/bridge-actions.js";
import { ActionRegistry } from "../runtime/actions.js";
import { AgentNetwork, validateNetwork } from "../runtime/kernel.js";
import { buildToolTable } from "../runtime/runner.js";

/**
 * Minimal deterministic DOM stub mirroring all element IDs from index.html so DeskPage.mount()
 * and manual form handlers run end-to-end inside Node tests.
 */
function makeDomStub() {
  const byId = new Map();
  const makeEl = (tag, id = "") => {
    const listeners = new Map();
    const el = {
      tagName: tag.toUpperCase(),
      id,
      className: "",
      value: "",
      textContent: "",
      children: [],
      append(...nodes) {
        this.children.push(...nodes);
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      dispatch(type, evt = { preventDefault() {} }) {
        for (const fn of listeners.get(type) || []) fn(evt);
      },
      findAll(pred, acc = []) {
        if (pred(this)) acc.push(this);
        for (const c of this.children) c.findAll?.(pred, acc);
        return acc;
      },
    };
    if (id) byId.set(id, el);
    return el;
  };
  const ids = [
    ["select", "stress-instrument"],
    ["select", "stress-side"],
    ["input", "stress-collateral"],
    ["input", "stress-leverage"],
    ["form", "stress-form"],
    ["div", "stress-output"],
    ["select", "kelly-instrument"],
    ["input", "kelly-prob"],
    ["input", "kelly-bankroll"],
    ["input", "kelly-fraction"],
    ["form", "kelly-form"],
    ["div", "kelly-output"],
    ["select", "ticket-instrument"],
    ["select", "ticket-side"],
    ["input", "ticket-collateral"],
    ["input", "ticket-leverage"],
    ["select", "ticket-strategy"],
    ["input", "ticket-trader"],
    ["input", "ticket-note"],
    ["form", "ticket-form"],
    ["div", "ticket-output"],
    ["form", "lookup-form"],
    ["input", "lookup-code"],
    ["input", "lookup-trader"],
    ["div", "lookup-output"],
    ["tbody", "instruments-tbody"],
    ["tbody", "tickets-tbody"],
  ];
  for (const [tag, id] of ids) makeEl(tag, id);
  return {
    querySelector: (sel) => (sel.startsWith("#") ? byId.get(sel.slice(1)) || null : null),
    createElement: (tag) => makeEl(tag),
    byId,
  };
}

test("1. Manifest, compiled network JSON, discovery files, and runtime validateNetwork() are aligned", async () => {
  const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));
  const networkJson = JSON.parse(await readFile(new URL("../perprisk_desk.network.json", import.meta.url), "utf8"));
  const links = JSON.parse(await readFile(new URL("../links.json", import.meta.url), "utf8"));
  const wellKnown = JSON.parse(await readFile(new URL("../.well-known/nsdeploy.json", import.meta.url), "utf8"));

  assert.equal(manifest.networks.length, 1);
  assert.equal(manifest.networks[0].name, "perprisk_desk");
  assert.equal(manifest.networks[0].front_man, "perprisk_director");
  assert.equal(manifest.actions.agentTools.length, 8);
  assert.equal(manifest.actions.bridge, "./bridge/action-bridge.html");
  assert.equal(typeof links, "object");
  assert.equal(wellKnown.exports[0].network, "perprisk_desk");

  const net = new AgentNetwork(networkJson, "perprisk_desk");
  assert.equal(net.findFrontMan(), "perprisk_director");
  const validation = validateNetwork(net);
  assert.deepEqual(validation.errors, []);

  // Execution safety separation: only perprisk_execution holds irreversible actions
  const director = net.getAgentSpec("perprisk_director");
  const execution = net.getAgentSpec("perprisk_execution");
  assert.ok(!director.tools.includes("website_commit_paper_hedge"));
  assert.ok(!director.tools.includes("website_cancel_paper_hedge"));
  assert.ok(execution.tools.includes("website_commit_paper_hedge"));
  assert.ok(execution.tools.includes("website_cancel_paper_hedge"));
});

test("2. Real ActionRegistry + buildToolTable enforce local-only vs bridge and hide irreversible tools without confirm", async () => {
  const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));
  const networkJson = JSON.parse(await readFile(new URL("../perprisk_desk.network.json", import.meta.url), "utf8"));
  const net = new AgentNetwork(networkJson, "perprisk_desk");
  const scope = { base: "https://syk808.github.io/perprisk-agentic-web/", network: "perprisk_desk" };

  // Local top-level registration via real ActionRegistry
  const localReg = new ActionRegistry();
  registerSiteActions({ register: (def) => localReg.register(scope, def) });
  assert.equal(localReg.catalog(scope).length, 8);

  const execSpec = net.getAgentSpec("perprisk_execution");
  // Without confirmWebsiteActions -> irreversible tools MUST be withheld
  const noConfirm = await buildToolTable(
    { network: net, manifest, actions: localReg, baseOrigin: scope.base, isTop: true },
    execSpec,
    [],
    null,
  );
  assert.ok(!noConfirm.toolByName.has("website_commit_paper_hedge"));
  assert.ok(!noConfirm.toolByName.has("website_cancel_paper_hedge"));

  // With confirmWebsiteActions -> irreversible tools ARE offered
  const withConfirm = await buildToolTable(
    {
      network: net,
      manifest,
      actions: localReg,
      baseOrigin: scope.base,
      isTop: true,
      confirmWebsiteActions: async () => true,
    },
    execSpec,
    [],
    null,
  );
  assert.ok(withConfirm.toolByName.has("website_commit_paper_hedge"));
  assert.ok(withConfirm.toolByName.has("website_cancel_paper_hedge"));

  // Bridge registration: cross-origin caller (isTop: false) gets ONLY the 4 read-only bridge tools
  const bridgeReg = new ActionRegistry();
  registerBridgeActions({ register: (def) => bridgeReg.register(scope, def) });
  const dirSpec = net.getAgentSpec("perprisk_director");
  const remoteTools = await buildToolTable(
    { network: net, manifest, actions: bridgeReg, baseOrigin: scope.base, isTop: false },
    dirSpec,
    [],
    null,
  );
  assert.ok(remoteTools.toolByName.has("website_get_desk_state"));
  assert.ok(remoteTools.toolByName.has("website_simulate_perp_stress"));
  assert.ok(!remoteTools.toolByName.has("website_fill_risk_ticket"));
  assert.ok(!remoteTools.toolByName.has("website_look_up_ticket"));
});

test("3. RiskEngine computes leveraged longs, 1x & leveraged shorts, zero-sign normalization, and shock liquidations", () => {
  const long10 = RiskEngine.simulatePerpStress({
    instrumentId: "btc-perp",
    side: "long",
    collateralUsd: 5000,
    leverage: 10,
  });
  assert.equal(long10.ok, true);
  assert.equal(long10.notionalUsd, 50000);
  assert.equal(long10.liquidationPriceUsd, 91112.5);
  assert.equal(long10.bufferToLiqPct, 7.5);
  assert.equal(long10.riskRating, "CRITICAL");
  assert.equal(long10.funding8hUsd, -6);
  assert.equal(long10.shocks[0].liquidated, true);

  // 1x SHORT MUST still compute an upper liquidation price (entry * (1 + 1 - mmr) = $194,537.50)
  const short1x = RiskEngine.simulatePerpStress({
    instrumentId: "btc-perp",
    side: "short",
    collateralUsd: 5000,
    leverage: 1,
  });
  assert.equal(short1x.ok, true);
  assert.equal(short1x.liquidationPriceUsd, 194537.5);
  assert.equal(short1x.bufferToLiqPct, 97.5);
  assert.equal(short1x.shocks[0].signedMovePct, 10);
  assert.equal(short1x.shocks[0].shockedPriceUsd, 108350);

  // 1x LONG has no liquidation price (null) and collar 0% funding has no -0
  const long1xCollar = RiskEngine.simulatePerpStress({
    instrumentId: "nvda-0dte-collar",
    side: "long",
    collateralUsd: 1000,
    leverage: 1,
  });
  assert.equal(long1xCollar.ok, true);
  assert.equal(long1xCollar.liquidationPriceUsd, null);
  assert.ok(Object.is(long1xCollar.funding8hUsd, 0), "funding8hUsd must be +0, never -0");

  // Refusals
  const badLev = RiskEngine.simulatePerpStress({
    instrumentId: "sol-perp",
    side: "long",
    collateralUsd: 1000,
    leverage: 20,
  });
  assert.equal(badLev.ok, false);
  const badShortPred = RiskEngine.simulatePerpStress({
    instrumentId: "fed-cut-yes",
    side: "short",
    collateralUsd: 500,
    leverage: 1,
  });
  assert.equal(badShortPred.ok, false);
});

test("4. RiskEngine computes exact unrounded-fraction binary Kelly sizing (YES and NO fade)", () => {
  const yesRes = RiskEngine.sizePredictionBet({
    instrumentId: "fed-cut-yes",
    trueProbPct: 74,
    bankrollUsd: 10000,
    kellyFraction: 0.25,
  });
  assert.equal(yesRes.ok, true);
  assert.equal(yesRes.marketImpliedProbPct, 62);
  assert.equal(yesRes.edgePct, 12);
  assert.equal(yesRes.recommendedSide, "BUY YES");
  // Exact (0.12 / 0.38) * 0.25 * 10000 = 789.47
  assert.equal(yesRes.stakeUsd, 789.47);
  assert.ok(yesRes.expectedProfitUsd > 150);

  const noRes = RiskEngine.sizePredictionBet({
    instrumentId: "fed-cut-yes",
    trueProbPct: 50,
    bankrollUsd: 10000,
    kellyFraction: 0.25,
  });
  assert.equal(noRes.ok, true);
  assert.equal(noRes.recommendedSide, "BUY NO (fade YES)");
  assert.ok(noRes.stakeUsd > 0);
});

test("5. Read actions are strictly side-effect-free (zero state or DOM mutation)", () => {
  const dom = makeDomStub();
  const page = new DeskPage(dom);
  page.mount();

  const beforeStress = page.lastStress;
  const beforeKelly = page.lastKelly;
  const beforeLookup = page.lastLookup;
  const beforeStressText = dom.byId.get("stress-output").textContent;
  const beforeKellyText = dom.byId.get("kelly-output").textContent;
  const beforeLookupText = dom.byId.get("lookup-output").textContent;

  const s = page.simulatePerpStress({ instrumentId: "eth-perp", side: "short", collateralUsd: 3000, leverage: 5 });
  const k = page.sizePredictionBet({ instrumentId: "eth-staking-etf-yes", trueProbPct: 60, bankrollUsd: 8000 });
  const l = page.lookUpTicket("PRD-8K2M", "Chen");

  assert.equal(s.ok, true);
  assert.equal(k.ok, true);
  assert.equal(l.ok, true);
  assert.equal(page.lastStress, beforeStress);
  assert.equal(page.lastKelly, beforeKelly);
  assert.equal(page.lastLookup, beforeLookup);
  assert.equal(dom.byId.get("stress-output").textContent, beforeStressText);
  assert.equal(dom.byId.get("kelly-output").textContent, beforeKellyText);
  assert.equal(dom.byId.get("lookup-output").textContent, beforeLookupText);
});

test("6. DeskPage.mount() renders instruments/tickets, shows SHORT '+' shocks, shows manual validation errors, and syncs cancel", () => {
  const dom = makeDomStub();
  const page = new DeskPage(dom);
  page.mount();

  assert.equal(dom.byId.get("instruments-tbody").children.length, DeskData.INSTRUMENTS.length);
  assert.equal(dom.byId.get("tickets-tbody").children.length, DeskData.SEED_TICKETS.length);

  // Manual SHORT stress test renders '+' adverse shock direction
  dom.byId.get("stress-instrument").value = "eth-perp";
  dom.byId.get("stress-side").value = "short";
  dom.byId.get("stress-collateral").value = "3000";
  dom.byId.get("stress-leverage").value = "5";
  dom.byId.get("stress-form").dispatch("submit");
  assert.match(dom.byId.get("stress-output").textContent, /\+10% → \$3,762\.00/);

  // Manual invalid leverage shows error box instead of silently failing
  dom.byId.get("stress-instrument").value = "sol-perp";
  dom.byId.get("stress-leverage").value = "15";
  dom.byId.get("stress-form").dispatch("submit");
  assert.equal(dom.byId.get("stress-output").className, "result-box error");
  assert.match(dom.byId.get("stress-output").textContent, /1x and 10x/);

  // Manual invalid Kelly probability shows error box
  dom.byId.get("kelly-instrument").value = "fed-cut-yes";
  dom.byId.get("kelly-prob").value = "100";
  dom.byId.get("kelly-bankroll").value = "5000";
  dom.byId.get("kelly-fraction").value = "0.25";
  dom.byId.get("kelly-form").dispatch("submit");
  assert.equal(dom.byId.get("kelly-output").className, "result-box error");

  // Agent commit & cancel keep #ticket-output and #lookup-output synchronized
  const committed = page.commitPaperHedge({
    instrumentId: "sol-perp",
    side: "long",
    collateralUsd: 2000,
    leverage: 4,
    strategy: "liquidation-buffer-hedge",
    traderName: "Alex",
    note: "Sync check",
  });
  assert.equal(committed.ok, true);
  assert.match(dom.byId.get("ticket-output").textContent, new RegExp(committed.ticket.code));

  // Fee mismatch within 1 cent (0.01) is rejected under 0.001 tolerance
  const offByCent = page.cancelPaperHedge(committed.ticket.code, "Alex", 4.01);
  assert.equal(offByCent.ok, false);

  const cancelled = page.cancelPaperHedge(committed.ticket.code, "Alex", 4);
  assert.equal(cancelled.ok, true);
  assert.match(dom.byId.get("lookup-output").textContent, /Status: cancelled/);
});

test("7. AssistantMount dialogContent & review() enforce single-action confirmation, valid details, and partner delegation", async () => {
  const page = new DeskPage(null);
  App.page = page;
  const origin = "https://syk808.github.io";

  // 1x long commit displays "None (1x)" instead of "$0"
  const c1 = AssistantMount.dialogContent({
    action: "commit_paper_hedge",
    origin,
    effect: "irreversible",
    arguments: {
      instrumentId: "fed-cut-yes",
      side: "long",
      collateralUsd: 500,
      leverage: 1,
      strategy: "kelly-event-sizing",
      traderName: "Sam",
    },
  });
  assert.equal(c1.refusal, undefined);
  assert.equal(c1.details["Liquidation Price"], "None (1x)");
  assert.equal(c1.details.Collateral, "$500.00");

  // Invalid cancel returns refusal without mutating page state
  const cBad = AssistantMount.dialogContent({
    action: "cancel_paper_hedge",
    origin,
    effect: "irreversible",
    arguments: { code: "NOPE", traderName: "Sam", expectedCloseFeeUsd: 1 },
  });
  assert.ok(cBad.refusal);
  assert.equal(page.lastLookup, null);

  // Bundled calls with irreversible action reject cleanly
  const prevDoc = globalThis.document;
  globalThis.document = { URL: `${origin}/perprisk-agentic-web/`, activeElement: null, querySelector: () => null };
  let delegatedPartner = false;
  AssistantMount.defaultReview = async () => {
    delegatedPartner = true;
    return true;
  };
  try {
    await assert.rejects(
      () =>
        AssistantMount.review([
          { action: "commit_paper_hedge", origin, effect: "irreversible", arguments: {} },
          { action: "fill_risk_ticket", origin, effect: "write", arguments: {} },
        ]),
      /dedicated confirmation/,
    );
    const partnerOk = await AssistantMount.review([
      { action: "partner_act", origin: "https://other.example", effect: "write", arguments: {} },
    ]);
    assert.equal(partnerOk, true);
    assert.equal(delegatedPartner, true);
  } finally {
    globalThis.document = prevDoc;
  }
});

test("8. Bridge public catalog exposes zero user session tickets", () => {
  const bridgeMap = new Map();
  registerBridgeActions({ register: (spec) => bridgeMap.set(spec.name, spec) });
  assert.equal(bridgeMap.size, 4);
  for (const spec of bridgeMap.values()) {
    assert.equal(spec.effect, "read");
    assert.equal(spec.availability, "bridge");
  }
  const catalog = bridgeMap.get("get_desk_state").execute();
  assert.equal(catalog.instruments.length, DeskData.INSTRUMENTS.length);
  assert.equal(catalog.ticketCodesSummary, undefined);
});
