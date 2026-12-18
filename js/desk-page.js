import { DeskData } from "./desk-data.js";
import { RiskEngine } from "./risk-engine.js";

/**
 * Single source of truth for PerpRisk Desk page state & operations.
 * Read actions are strictly side-effect-free; manual forms render their own panels;
 * confirmed writes/cancellations keep all visible page panels synchronized.
 */
export class DeskPage {
  constructor(doc = null) {
    this.doc = doc;
    this.stateVersion = 1;
    this.tickets = DeskData.SEED_TICKETS.map((t) => ({ ...t }));
    this.draft = {
      instrumentId: "btc-perp",
      side: "long",
      collateralUsd: 2500,
      leverage: 5,
      strategy: "liquidation-buffer-hedge",
      note: "",
    };
    this.lastStress = RiskEngine.simulatePerpStress({
      instrumentId: "btc-perp",
      side: "long",
      collateralUsd: 2500,
      leverage: 5,
    });
    this.lastKelly = RiskEngine.sizePredictionBet({
      instrumentId: "fed-cut-yes",
      trueProbPct: 72,
      bankrollUsd: 5000,
      kellyFraction: 0.25,
    });
    this.latestCommitted = null;
    this.lastLookup = null;
    this.nextSeq = 101;
  }

  static fmtMoney(n) {
    return `$${Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  static publicCatalog() {
    return {
      deskName: "PerpRisk Desk",
      today: new Date().toISOString().slice(0, 10),
      demoModeNotice:
        "Paper-simulation risk desk only: tickets live in this browser tab until refresh; zero real funds or live exchange orders.",
      instruments: DeskData.INSTRUMENTS.map((i) => ({ ...i })),
      hedgeStrategies: DeskData.HEDGE_STRATEGIES.slice(),
      limits: { ...DeskData.LIMITS },
      unsupported: DeskData.UNSUPPORTED.slice(),
    };
  }

  readState() {
    return {
      ...DeskPage.publicCatalog(),
      stateVersion: this.stateVersion,
      draft: { ...this.draft },
      lastStress: this.lastStress,
      lastKelly: this.lastKelly,
      activeTicketsCount: this.tickets.filter((t) => t.status === "active").length,
      ticketCodesSummary: this.tickets.map((t) => ({
        code: t.code,
        instrumentId: t.instrumentId,
        side: t.side,
        collateralUsd: t.collateralUsd,
        leverage: t.leverage,
        status: t.status,
      })),
      latestCommitted: this.latestCommitted ? { ...this.latestCommitted } : null,
      lastLookup: this.lastLookup,
    };
  }

  /**
   * Pure read-only stress calculation (safe for agent read actions — zero state/DOM mutation).
   */
  simulatePerpStress(args) {
    return RiskEngine.simulatePerpStress(args);
  }

  /**
   * Pure read-only Kelly sizing calculation (safe for agent read actions — zero state/DOM mutation).
   */
  sizePredictionBet(args) {
    return RiskEngine.sizePredictionBet(args);
  }

  fillTicketDraft(args) {
    const check = this.checkTicketInput({
      instrumentId: args.instrumentId,
      side: args.side,
      collateralUsd: args.collateralUsd,
      leverage: args.leverage,
      strategy: args.strategy,
      traderName: "Draft",
      note: args.note ?? "",
    });
    if (!check.ok) return check;
    this.draft = {
      instrumentId: args.instrumentId,
      side: args.side,
      collateralUsd: RiskEngine.round2(args.collateralUsd),
      leverage: args.leverage,
      strategy: args.strategy,
      note: String(args.note ?? "").trim(),
    };
    this.stateVersion += 1;
    this.syncDraftForm();
    return {
      ok: true,
      stateVersion: this.stateVersion,
      draft: { ...this.draft },
      stressPreview: check.stress,
    };
  }

  checkTicketInput(args) {
    const stress = RiskEngine.simulatePerpStress({
      instrumentId: args.instrumentId,
      side: args.side,
      collateralUsd: args.collateralUsd,
      leverage: args.leverage,
    });
    if (!stress.ok) return stress;
    if (!DeskData.HEDGE_STRATEGIES.includes(args.strategy)) {
      return {
        ok: false,
        reason: `Strategy must be one of: ${DeskData.HEDGE_STRATEGIES.join(", ")}.`,
        field: "strategy",
      };
    }
    const trader = String(args.traderName ?? "").trim();
    if (!trader || trader.length > 60) {
      return { ok: false, reason: "Provide a trader label (1–60 characters).", field: "traderName" };
    }
    const activeCount = this.tickets.filter((t) => t.status === "active").length;
    if (activeCount >= DeskData.LIMITS.maxOpenPaperTickets) {
      return {
        ok: false,
        reason: `Maximum of ${DeskData.LIMITS.maxOpenPaperTickets} active paper tickets reached; cancel an existing ticket first.`,
      };
    }
    return {
      ok: true,
      stress,
      ticketPreview: {
        traderName: trader,
        instrumentId: stress.instrumentId,
        instrumentName: stress.instrumentName,
        side: stress.side,
        collateralUsd: stress.collateralUsd,
        leverage: stress.leverage,
        notionalUsd: stress.notionalUsd,
        liquidationPriceUsd: stress.liquidationPriceUsd,
        estimatedFeeUsd: stress.estimatedFeeUsd,
        strategy: args.strategy,
        note: String(args.note ?? "").trim().slice(0, 240),
      },
    };
  }

  commitPaperHedge(args) {
    const check = this.checkTicketInput(args);
    if (!check.ok) return check;
    const code = `PRD-${(this.nextSeq++).toString(36).toUpperCase().padStart(4, "0")}`;
    const ticket = {
      code,
      traderName: check.ticketPreview.traderName,
      instrumentId: check.ticketPreview.instrumentId,
      side: check.ticketPreview.side,
      collateralUsd: check.ticketPreview.collateralUsd,
      leverage: check.ticketPreview.leverage,
      strategy: check.ticketPreview.strategy,
      note: check.ticketPreview.note,
      status: "active",
      createdAt: new Date().toISOString().slice(0, 10),
    };
    this.tickets.unshift(ticket);
    this.latestCommitted = ticket;
    this.stateVersion += 1;
    this.renderTickets();
    this.renderCommitResult({ ok: true, ticket, stress: check.stress });
    return {
      ok: true,
      stateVersion: this.stateVersion,
      ticket,
      stress: check.stress,
      closeFeeIfCancelledUsd: RiskEngine.closeFeeUsd(ticket),
    };
  }

  /**
   * Pure read-only ticket lookup (safe for agent read actions and pre-confirmation dialog inspection).
   */
  lookUpTicket(code, traderName) {
    const normCode = String(code ?? "").trim().toUpperCase();
    const normTrader = String(traderName ?? "").trim().toLowerCase();
    const found = this.tickets.find(
      (t) => t.code.toUpperCase() === normCode && t.traderName.toLowerCase() === normTrader,
    );
    if (!found) {
      return {
        ok: false,
        reason: `No paper ticket matching code "${normCode}" under trader "${String(traderName ?? "").trim()}".`,
      };
    }
    const inst = DeskData.byId(found.instrumentId);
    const closeFeeUsd = RiskEngine.closeFeeUsd(found);
    return {
      ok: true,
      ticket: { ...found },
      instrumentName: inst ? inst.name : found.instrumentId,
      notionalUsd: RiskEngine.round2(found.collateralUsd * found.leverage),
      closeFeeUsd,
    };
  }

  checkCancelTicket(code, traderName, expectedCloseFeeUsd) {
    const found = this.lookUpTicket(code, traderName);
    if (!found.ok) return found;
    if (found.ticket.status !== "active") {
      return { ok: false, reason: `Ticket ${found.ticket.code} is already ${found.ticket.status}.` };
    }
    if (!Number.isFinite(expectedCloseFeeUsd) || Math.abs(expectedCloseFeeUsd - found.closeFeeUsd) > 0.001) {
      return {
        ok: false,
        reason: `Close fee mismatch: current simulated close fee is ${DeskPage.fmtMoney(found.closeFeeUsd)}, not ${DeskPage.fmtMoney(expectedCloseFeeUsd)}.`,
      };
    }
    return found;
  }

  cancelPaperHedge(code, traderName, expectedCloseFeeUsd) {
    const check = this.checkCancelTicket(code, traderName, expectedCloseFeeUsd);
    if (!check.ok) return check;
    const target = this.tickets.find((t) => t.code === check.ticket.code);
    target.status = "cancelled";
    this.stateVersion += 1;
    const updatedLookup = {
      ok: true,
      ticket: { ...target },
      instrumentName: check.instrumentName,
      notionalUsd: check.notionalUsd,
      closeFeeUsd: check.closeFeeUsd,
    };
    this.lastLookup = updatedLookup;
    this.renderTickets();
    this.renderCancelResult(updatedLookup, check.closeFeeUsd);
    return {
      ok: true,
      stateVersion: this.stateVersion,
      ticket: { ...target },
      appliedCloseFeeUsd: check.closeFeeUsd,
    };
  }

  // ---- DOM rendering helpers (safe no-ops when doc is null) ----
  mount() {
    if (!this.doc) return;
    this.populateSelects();
    this.renderInstruments();
    this.renderStressResult(this.lastStress);
    this.renderKellyResult(this.lastKelly);
    this.syncDraftForm();
    this.renderTickets();
    this.bindForms();
  }

  populateSelects() {
    const stressSel = this.doc.querySelector("#stress-instrument");
    const ticketSel = this.doc.querySelector("#ticket-instrument");
    const kellySel = this.doc.querySelector("#kelly-instrument");
    for (const inst of DeskData.INSTRUMENTS) {
      if (stressSel) {
        const opt = this.doc.createElement("option");
        opt.value = inst.id;
        opt.textContent = `${inst.name} ($${inst.markPriceUsd} · max ${inst.maxLeverage}x)`;
        stressSel.append(opt);
      }
      if (ticketSel) {
        const opt = this.doc.createElement("option");
        opt.value = inst.id;
        opt.textContent = `${inst.name} ($${inst.markPriceUsd})`;
        ticketSel.append(opt);
      }
      if (kellySel && inst.category === "prediction") {
        const opt = this.doc.createElement("option");
        opt.value = inst.id;
        opt.textContent = `${inst.name} (${Math.round(inst.markPriceUsd * 100)}¢)`;
        kellySel.append(opt);
      }
    }
  }

  renderInstruments() {
    const body = this.doc?.querySelector("#instruments-tbody");
    if (!body) return;
    body.textContent = "";
    for (const inst of DeskData.INSTRUMENTS) {
      const tr = this.doc.createElement("tr");
      const cells = [
        `${inst.name} (${inst.id})`,
        inst.category,
        `$${inst.markPriceUsd.toLocaleString("en-US")}`,
        `${inst.maxLeverage}x / ${inst.maintenanceMarginPct}%`,
        inst.funding8hPct ? `${inst.funding8hPct}%` : "0%",
        `${inst.takerFeeBps} bps`,
      ];
      for (const c of cells) {
        const td = this.doc.createElement("td");
        td.textContent = c;
        tr.append(td);
      }
      body.append(tr);
    }
  }

  renderStressResult(res) {
    const box = this.doc?.querySelector("#stress-output");
    if (!box || !res) return;
    if (!res.ok) {
      box.className = "result-box error";
      box.textContent = res.reason;
      return;
    }
    box.className = "result-box ok";
    const sign = res.side === "short" ? "+" : "-";
    const liqText = res.liquidationPriceUsd === null ? "None (1x)" : DeskPage.fmtMoney(res.liquidationPriceUsd);
    const shockSummary = res.shocks
      .map(
        (s) =>
          `${sign}${s.adverseMovePct}% → ${DeskPage.fmtMoney(s.shockedPriceUsd)} (${s.liquidated ? "LIQUIDATED" : `Eq ${DeskPage.fmtMoney(s.equityAfterUsd)}`})`,
      )
      .join(" | ");
    box.textContent = `${res.instrumentName} ${res.side.toUpperCase()} ${res.leverage}x · Notional ${DeskPage.fmtMoney(res.notionalUsd)} · Liq ${liqText} (${res.bufferToLiqPct}% buffer, ${res.riskRating}) · 8h Funding ${DeskPage.fmtMoney(res.funding8hUsd)} · Shocks: ${shockSummary}`;
  }

  renderKellyResult(res) {
    const box = this.doc?.querySelector("#kelly-output");
    if (!box || !res) return;
    if (!res.ok) {
      box.className = "result-box error";
      box.textContent = res.reason;
      return;
    }
    box.className = "result-box ok";
    box.textContent = `${res.instrumentName}: Market ${res.marketImpliedProbPct}% vs Model ${res.trueProbPct}% (Edge ${res.edgePct > 0 ? "+" : ""}${res.edgePct}%) → ${res.recommendedSide} · ${res.kellyMultiplier}x Kelly Stake ${DeskPage.fmtMoney(res.stakeUsd)} (${res.appliedStakePct}% bankroll, Pre-Fee EV +${DeskPage.fmtMoney(res.expectedProfitUsd)}).`;
  }

  renderCommitResult(res) {
    const out = this.doc?.querySelector("#ticket-output");
    if (!out || !res) return;
    if (!res.ok) {
      out.className = "result-box error";
      out.textContent = res.reason;
      return;
    }
    const liqText =
      res.stress.liquidationPriceUsd === null ? "None (1x)" : DeskPage.fmtMoney(res.stress.liquidationPriceUsd);
    out.className = "result-box ok";
    out.textContent = `Committed simulated ticket ${res.ticket.code} (${res.stress.instrumentName} ${res.stress.side.toUpperCase()} ${res.stress.leverage}x · Liq ${liqText}).`;
  }

  renderCancelResult(lookupRes, appliedCloseFeeUsd) {
    const box = this.doc?.querySelector("#lookup-output");
    if (!box) return;
    box.className = "result-box ok";
    box.textContent = `Cancelled ${lookupRes.ticket.code} (${lookupRes.ticket.traderName}) · Status: cancelled · Recorded simulated close fee ${DeskPage.fmtMoney(appliedCloseFeeUsd)}.`;
  }

  syncDraftForm() {
    if (!this.doc) return;
    const setVal = (sel, val) => {
      const el = this.doc.querySelector(sel);
      if (el) el.value = String(val);
    };
    setVal("#ticket-instrument", this.draft.instrumentId);
    setVal("#ticket-side", this.draft.side);
    setVal("#ticket-collateral", this.draft.collateralUsd);
    setVal("#ticket-leverage", this.draft.leverage);
    setVal("#ticket-strategy", this.draft.strategy);
    setVal("#ticket-note", this.draft.note);
  }

  renderTickets() {
    const body = this.doc?.querySelector("#tickets-tbody");
    if (!body) return;
    body.textContent = "";
    for (const t of this.tickets) {
      const tr = this.doc.createElement("tr");
      const cells = [
        t.code,
        t.traderName,
        `${t.instrumentId} (${t.side} ${t.leverage}x)`,
        DeskPage.fmtMoney(t.collateralUsd),
        DeskPage.fmtMoney(RiskEngine.closeFeeUsd(t)),
        t.status,
      ];
      for (const c of cells) {
        const td = this.doc.createElement("td");
        td.textContent = c;
        tr.append(td);
      }
      const actionTd = this.doc.createElement("td");
      if (t.status === "active") {
        const fee = RiskEngine.closeFeeUsd(t);
        const btn = this.doc.createElement("button");
        btn.type = "button";
        btn.className = "mini-cancel-btn";
        btn.textContent = "Cancel";
        btn.addEventListener("click", () => {
          this.cancelPaperHedge(t.code, t.traderName, fee);
        });
        actionTd.append(btn);
      } else {
        actionTd.textContent = "—";
      }
      tr.append(actionTd);
      body.append(tr);
    }
  }

  renderLookup(res) {
    const box = this.doc?.querySelector("#lookup-output");
    if (!box) return;
    if (!res.ok) {
      box.className = "result-box error";
      box.textContent = res.reason;
      return;
    }
    box.className = "result-box ok";
    box.textContent = `${res.ticket.code} (${res.ticket.traderName}) · ${res.instrumentName} ${res.ticket.side.toUpperCase()} ${res.ticket.leverage}x · Notional ${DeskPage.fmtMoney(res.notionalUsd)} · Status: ${res.ticket.status} · Close Fee: ${DeskPage.fmtMoney(res.closeFeeUsd)}`;
  }

  bindForms() {
    const stressForm = this.doc.querySelector("#stress-form");
    if (stressForm) {
      stressForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const res = this.simulatePerpStress({
          instrumentId: this.doc.querySelector("#stress-instrument").value,
          side: this.doc.querySelector("#stress-side").value,
          collateralUsd: Number(this.doc.querySelector("#stress-collateral").value),
          leverage: Number(this.doc.querySelector("#stress-leverage").value),
        });
        if (res.ok) this.lastStress = res;
        this.renderStressResult(res);
      });
    }
    const kellyForm = this.doc.querySelector("#kelly-form");
    if (kellyForm) {
      kellyForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const res = this.sizePredictionBet({
          instrumentId: this.doc.querySelector("#kelly-instrument").value,
          trueProbPct: Number(this.doc.querySelector("#kelly-prob").value),
          bankrollUsd: Number(this.doc.querySelector("#kelly-bankroll").value),
          kellyFraction: Number(this.doc.querySelector("#kelly-fraction").value),
        });
        if (res.ok) this.lastKelly = res;
        this.renderKellyResult(res);
      });
    }
    const ticketForm = this.doc.querySelector("#ticket-form");
    if (ticketForm) {
      ticketForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const res = this.commitPaperHedge({
          instrumentId: this.doc.querySelector("#ticket-instrument").value,
          side: this.doc.querySelector("#ticket-side").value,
          collateralUsd: Number(this.doc.querySelector("#ticket-collateral").value),
          leverage: Number(this.doc.querySelector("#ticket-leverage").value),
          strategy: this.doc.querySelector("#ticket-strategy").value,
          traderName: this.doc.querySelector("#ticket-trader").value,
          note: this.doc.querySelector("#ticket-note").value,
        });
        if (!res.ok) this.renderCommitResult(res);
      });
    }
    const lookupForm = this.doc.querySelector("#lookup-form");
    if (lookupForm) {
      lookupForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const res = this.lookUpTicket(
          this.doc.querySelector("#lookup-code").value,
          this.doc.querySelector("#lookup-trader").value,
        );
        if (res.ok) this.lastLookup = res;
        this.renderLookup(res);
      });
    }
  }
}
