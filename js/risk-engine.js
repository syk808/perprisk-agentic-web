import { DeskData } from "./desk-data.js";

/**
 * Pure deterministic quantitative risk calculations shared by manual UI, site actions, and bridge.
 */
export class RiskEngine {
  static round2(n) {
    const r = Math.round(n * 100) / 100;
    return r === 0 ? 0 : r;
  }

  static round4(n) {
    const r = Math.round(n * 10000) / 10000;
    return r === 0 ? 0 : r;
  }

  /**
   * Simulates linear-margin liquidation thresholds, 8h funding carry, and adverse shock drawdowns
   * for perpetuals and linear-margin collar sleeves.
   */
  static simulatePerpStress({ instrumentId, side, collateralUsd, leverage }) {
    const inst = DeskData.byId(instrumentId);
    if (!inst) {
      return { ok: false, reason: `Unknown instrument "${instrumentId}".`, field: "instrumentId" };
    }
    if (side !== "long" && side !== "short") {
      return { ok: false, reason: 'Side must be "long" or "short".', field: "side" };
    }
    if (inst.category === "prediction" && side === "short") {
      return {
        ok: false,
        reason: "Binary prediction contracts only allow long YES exposure (use size_prediction_bet for edge sizing).",
        field: "side",
      };
    }
    if (!Number.isFinite(collateralUsd) || collateralUsd < DeskData.LIMITS.minCollateralUsd || collateralUsd > DeskData.LIMITS.maxCollateralUsd) {
      return {
        ok: false,
        reason: `Collateral must be between $${DeskData.LIMITS.minCollateralUsd} and $${DeskData.LIMITS.maxCollateralUsd}.`,
        field: "collateralUsd",
      };
    }
    if (!Number.isFinite(leverage) || leverage < 1 || leverage > inst.maxLeverage) {
      return {
        ok: false,
        reason: `${inst.name} allows leverage between 1x and ${inst.maxLeverage}x.`,
        field: "leverage",
      };
    }

    const notionalUsd = RiskEngine.round2(collateralUsd * leverage);
    const entryPriceUsd = inst.markPriceUsd;
    const positionUnits = RiskEngine.round4(notionalUsd / entryPriceUsd);
    const mmr = inst.maintenanceMarginPct / 100;
    const maintenanceMarginUsd = RiskEngine.round2(notionalUsd * mmr);
    const estimatedFeeUsd = RiskEngine.round2((notionalUsd * inst.takerFeeBps) / 10000);

    // Shorts can always be liquidated (including 1x shorts if price nearly doubles);
    // fully-collateralized 1x longs have no liquidation price (null).
    let liquidationPriceUsd = null;
    let bufferToLiqPct = 100;
    if (side === "short") {
      liquidationPriceUsd = RiskEngine.round2(entryPriceUsd * (1 + 1 / leverage - mmr));
      bufferToLiqPct = RiskEngine.round2(((liquidationPriceUsd - entryPriceUsd) / entryPriceUsd) * 100);
    } else if (leverage > 1) {
      liquidationPriceUsd = Math.max(0, RiskEngine.round2(entryPriceUsd * (1 - 1 / leverage + mmr)));
      bufferToLiqPct = RiskEngine.round2(((entryPriceUsd - liquidationPriceUsd) / entryPriceUsd) * 100);
    }

    // Positive funding means longs pay shorts
    const fundingSign = side === "long" ? -1 : 1;
    const funding8hUsd = RiskEngine.round2(fundingSign * notionalUsd * (inst.funding8hPct / 100));
    const fundingAnnualizedPct = RiskEngine.round2(fundingSign * inst.funding8hPct * 3 * 365);

    const shocks = DeskData.LIMITS.defaultShockPcts.map((rawPct) => {
      const signedShockPct = side === "long" ? rawPct : -rawPct;
      const shockedPriceUsd = RiskEngine.round2(entryPriceUsd * (1 + signedShockPct / 100));
      const pnlUsd =
        side === "long"
          ? RiskEngine.round2((shockedPriceUsd - entryPriceUsd) * (notionalUsd / entryPriceUsd))
          : RiskEngine.round2((entryPriceUsd - shockedPriceUsd) * (notionalUsd / entryPriceUsd));
      const equityAfterUsd = RiskEngine.round2(collateralUsd + pnlUsd);
      const liquidated = (side === "short" || leverage > 1) && equityAfterUsd <= maintenanceMarginUsd;
      return {
        adverseMovePct: Math.abs(rawPct),
        signedMovePct: signedShockPct,
        shockedPriceUsd,
        pnlUsd,
        equityAfterUsd: liquidated ? 0 : Math.max(0, equityAfterUsd),
        liquidated,
      };
    });

    const riskRating =
      bufferToLiqPct < 8 ? "CRITICAL" : bufferToLiqPct < 18 ? "ELEVATED" : "MODERATE";

    return {
      ok: true,
      instrumentId: inst.id,
      instrumentName: inst.name,
      category: inst.category,
      side,
      entryPriceUsd,
      collateralUsd: RiskEngine.round2(collateralUsd),
      leverage,
      notionalUsd,
      positionUnits,
      maintenanceMarginUsd,
      liquidationPriceUsd,
      bufferToLiqPct,
      estimatedFeeUsd,
      funding8hUsd,
      fundingAnnualizedPct,
      riskRating,
      shocks,
      modelNote:
        inst.category === "options"
          ? "Linear margin stress approximation for collar sleeve (capped option wing payoffs modeled linearly)."
          : undefined,
    };
  }

  /**
   * Computes binary prediction market edge, full Kelly, and fractional Kelly stake sizing (pre-fee EV).
   */
  static sizePredictionBet({ instrumentId, trueProbPct, bankrollUsd, kellyFraction = 0.25 }) {
    const inst = DeskData.byId(instrumentId);
    if (!inst) {
      return { ok: false, reason: `Unknown instrument "${instrumentId}".`, field: "instrumentId" };
    }
    if (inst.category !== "prediction") {
      return {
        ok: false,
        reason: `${inst.name} is a ${inst.category} instrument, not a binary prediction market.`,
        field: "instrumentId",
      };
    }
    if (!Number.isFinite(trueProbPct) || trueProbPct < 1 || trueProbPct > 99) {
      return { ok: false, reason: "Estimated true probability must be between 1% and 99%.", field: "trueProbPct" };
    }
    if (!Number.isFinite(bankrollUsd) || bankrollUsd < DeskData.LIMITS.minCollateralUsd || bankrollUsd > DeskData.LIMITS.maxCollateralUsd) {
      return {
        ok: false,
        reason: `Bankroll must be between $${DeskData.LIMITS.minCollateralUsd} and $${DeskData.LIMITS.maxCollateralUsd}.`,
        field: "bankrollUsd",
      };
    }
    if (
      !Number.isFinite(kellyFraction) ||
      kellyFraction < DeskData.LIMITS.minKellyFraction ||
      kellyFraction > DeskData.LIMITS.maxKellyFraction
    ) {
      return {
        ok: false,
        reason: `Kelly fraction must be between ${DeskData.LIMITS.minKellyFraction} and ${DeskData.LIMITS.maxKellyFraction}.`,
        field: "kellyFraction",
      };
    }

    const marketPrice = inst.markPriceUsd;
    const p = trueProbPct / 100;
    const edgePct = RiskEngine.round2((p - marketPrice) * 100);
    const recommendedSide = edgePct > 0 ? "BUY YES" : edgePct < 0 ? "BUY NO (fade YES)" : "NO TRADE";

    const winProb = edgePct >= 0 ? p : 1 - p;
    const contractCost = edgePct >= 0 ? marketPrice : 1 - marketPrice;
    const rawKelly = edgePct === 0 ? 0 : Math.max(0, (winProb - contractCost) / (1 - contractCost));
    const exactAppliedFraction = rawKelly * kellyFraction;
    const stakeUsd = RiskEngine.round2(bankrollUsd * exactAppliedFraction);
    const shares = contractCost > 0 ? RiskEngine.round2(stakeUsd / contractCost) : 0;
    const payoutIfWinUsd = RiskEngine.round2(shares * 1.0);
    const expectedProfitPreFeeUsd = RiskEngine.round2(stakeUsd * ((winProb - contractCost) / contractCost));
    const estimatedEntryFeeUsd = RiskEngine.round2((stakeUsd * inst.takerFeeBps) / 10000);

    return {
      ok: true,
      instrumentId: inst.id,
      instrumentName: inst.name,
      marketImpliedProbPct: RiskEngine.round2(marketPrice * 100),
      trueProbPct: RiskEngine.round2(trueProbPct),
      edgePct,
      recommendedSide,
      fullKellyPct: RiskEngine.round2(rawKelly * 100),
      kellyMultiplier: kellyFraction,
      appliedStakePct: RiskEngine.round2(exactAppliedFraction * 100),
      stakeUsd,
      shares,
      payoutIfWinUsd,
      expectedProfitUsd: expectedProfitPreFeeUsd,
      estimatedEntryFeeUsd,
      maxLossUsd: stakeUsd,
    };
  }

  /**
   * Computes deterministic simulated close fee for closing/cancelling a paper ticket.
   */
  static closeFeeUsd(ticket) {
    const inst = DeskData.byId(ticket.instrumentId);
    if (!inst) return 0;
    const notional = ticket.collateralUsd * ticket.leverage;
    return RiskEngine.round2((notional * inst.takerFeeBps) / 10000);
  }
}
