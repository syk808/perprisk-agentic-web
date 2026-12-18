import { App } from "./js/app.js";
import { ChatFollow } from "./chat-follow.js";

/**
 * Mounts Cognizant's Open Agentic Web reference runtime in #agent-app with custom confirmation
 * dialogs for irreversible simulated paper commits and cancellations.
 */
export class AssistantMount {
  static GREETING =
    "I can run liquidation stress tests on BTC/ETH/SOL perps & NVDA 0DTE collars, compute fractional Kelly stakes for binary prediction markets, look up paper tickets, and draft or commit confirmed paper hedges.";

  static DIALOGS = {
    commit_paper_hedge: {
      title: "Commit this simulated paper hedge ticket?",
      sentence:
        "This records an irreversible simulated paper ticket in this browser session. Zero real funds or live orders are involved.",
      confirm: "Commit paper ticket",
      decline: "Keep editing",
    },
    cancel_paper_hedge: {
      title: "Cancel this paper hedge ticket?",
      sentence:
        "This marks the simulated paper ticket cancelled and records the deterministic simulated close fee shown below.",
      confirm: "Cancel ticket",
      decline: "Keep ticket active",
    },
  };

  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    try {
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      AssistantMount.defaultReview = booted.engine.onActionConfirm;
      booted.engine.onActionConfirm = AssistantMount.review;
      AssistantMount.defaultConsent = booted.engine.onConsent;
      booted.engine.onConsent = AssistantMount.consent;
      ChatFollow.start(document.querySelector("#agent-app"));
      const needsKey = AssistantMount.needsKey(booted.engine);
      status.textContent = needsKey
        ? "Assistant ready — add your Mozilla Otari or OpenRouter/OpenAI key in AI model settings below."
        : "Assistant connected to PerpRisk Desk.";
      if (!needsKey) {
        AssistantMount.greet();
      }
      return booted.engine;
    } catch (error) {
      status.textContent = "The assistant could not load. You can still use all risk calculators directly.";
      console.error("Assistant startup failed", error);
      return null;
    }
  }

  static needsKey(engine) {
    return !engine.mockLLM && !engine.publisherFundedLLM && (!engine.byokKey || engine.byokKey === "demo");
  }

  static greet() {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) first.textContent = AssistantMount.GREETING;
  }

  static async review(items) {
    let confirmed = false;
    const pageOrigin = new URL(document.URL).origin;
    if (items.length > 1) {
      for (const item of items) {
        if (item.origin === pageOrigin && Object.hasOwn(AssistantMount.DIALOGS, item.action)) {
          throw new Error(
            `Nothing ran. "${AssistantMount.DIALOGS[item.action].confirm}" requires its own dedicated confirmation.`,
          );
        }
      }
    }
    const own = items.length === 1 && items[0].origin === pageOrigin;
    if (own && Object.hasOwn(AssistantMount.DIALOGS, items[0].action)) {
      const content = AssistantMount.dialogContent(items[0]);
      if (content.refusal) throw new Error(content.refusal);
      confirmed = await new Promise(AssistantMount.openDialog.bind(null, content));
    } else {
      confirmed = await AssistantMount.defaultReview(items);
    }
    AssistantMount.keepFocusInChat();
    return confirmed;
  }

  static async consent(info) {
    const decision = await AssistantMount.defaultConsent(info);
    AssistantMount.keepFocusInChat();
    return decision;
  }

  static dialogContent(item) {
    let details = {};
    try {
      details = AssistantMount.reviewDetails(item.action, item.arguments) || {};
    } catch (error) {
      console.error("Could not prepare confirmation details", error);
    }
    return {
      ...AssistantMount.DIALOGS[item.action],
      details,
      refusal: details.refusal,
      exact: `${item.action} on ${item.origin} (${item.effect})\n${JSON.stringify(item.arguments, null, 2)}`,
    };
  }

  static reviewDetails(action, args) {
    if (action === "commit_paper_hedge") {
      const check = App.page.checkTicketInput(args);
      if (!check.ok) return { refusal: check.reason };
      const p = check.ticketPreview;
      const fmt = (n) => `$${Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      return {
        Trader: p.traderName,
        Instrument: `${p.instrumentName} (${p.side.toUpperCase()} ${p.leverage}x)`,
        Collateral: fmt(p.collateralUsd),
        Notional: fmt(p.notionalUsd),
        "Liquidation Price": p.liquidationPriceUsd === null ? "None (1x)" : fmt(p.liquidationPriceUsd),
        "Simulated Fee": fmt(p.estimatedFeeUsd),
        Strategy: p.strategy,
        Note: p.note || "None",
      };
    }
    if (action === "cancel_paper_hedge") {
      const check = App.page.checkCancelTicket(args.code, args.traderName, args.expectedCloseFeeUsd);
      if (!check.ok) return { refusal: check.reason };
      const fmt = (n) => `$${Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      return {
        Ticket: check.ticket.code,
        Trader: check.ticket.traderName,
        Instrument: `${check.instrumentName} (${check.ticket.side.toUpperCase()} ${check.ticket.leverage}x)`,
        Notional: fmt(check.notionalUsd),
        "Simulated Close Fee": fmt(check.closeFeeUsd),
      };
    }
    return {};
  }

  static openDialog(content, resolve) {
    const dialog = document.createElement("dialog");
    dialog.className = "assistant-review";
    dialog.setAttribute("aria-labelledby", "assistant-review-title");
    const heading = document.createElement("h2");
    heading.id = "assistant-review-title";
    heading.textContent = content.title;
    heading.tabIndex = -1;
    heading.autofocus = true;
    const sentence = document.createElement("p");
    sentence.textContent = content.sentence;
    dialog.append(heading, sentence);

    const exact = document.createElement("details");
    const exactLabel = document.createElement("summary");
    exactLabel.textContent = "Technical details";
    const exactText = document.createElement("pre");
    exactText.textContent = content.exact;
    exact.append(exactLabel, exactText);

    const entries = Object.entries(content.details);
    if (entries.length) {
      const list = document.createElement("dl");
      for (const [label, value] of entries) {
        const dt = document.createElement("dt");
        dt.textContent = label;
        const dd = document.createElement("dd");
        dd.textContent = String(value);
        list.append(dt, dd);
      }
      dialog.append(list);
    } else {
      exact.open = true;
    }

    const confirmBtn = document.createElement("button");
    confirmBtn.textContent = content.confirm;
    confirmBtn.addEventListener("click", dialog.close.bind(dialog, "confirm"));
    const declineBtn = document.createElement("button");
    declineBtn.className = "assistant-decline";
    declineBtn.textContent = content.decline;
    declineBtn.addEventListener("click", dialog.close.bind(dialog, "decline"));
    dialog.addEventListener("close", () => {
      dialog.remove();
      resolve(dialog.returnValue === "confirm");
    });
    dialog.append(exact, confirmBtn, declineBtn);
    document.body.append(dialog);
    dialog.showModal();
  }

  static keepFocusInChat() {
    if (document.activeElement === document.body || document.activeElement === null) {
      document.querySelector("#ns-input")?.focus();
    }
  }
}

if (typeof window !== "undefined") {
  await AssistantMount.start();
}
