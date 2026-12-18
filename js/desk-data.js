/**
 * Canonical instrument catalog, risk limits, and initial paper tickets for PerpRisk Desk.
 * Pure static data — zero live keys, zero real funds, 100% client-side deterministic simulation.
 */
export class DeskData {
  static INSTRUMENTS = [
    {
      id: "btc-perp",
      name: "BTC-USD Perpetual",
      category: "perpetual",
      markPriceUsd: 98500,
      maxLeverage: 20,
      maintenanceMarginPct: 2.5,
      funding8hPct: 0.012,
      takerFeeBps: 4,
      notes: "Deepest crypto perpetual benchmark; 8-hour funding cadence.",
    },
    {
      id: "eth-perp",
      name: "ETH-USD Perpetual",
      category: "perpetual",
      markPriceUsd: 3420,
      maxLeverage: 15,
      maintenanceMarginPct: 3.3,
      funding8hPct: 0.015,
      takerFeeBps: 4,
      notes: "High-beta L1 perpetual; sensitive to ETH/BTC basis swings.",
    },
    {
      id: "sol-perp",
      name: "SOL-USD Perpetual",
      category: "perpetual",
      markPriceUsd: 218,
      maxLeverage: 10,
      maintenanceMarginPct: 5.0,
      funding8hPct: 0.022,
      takerFeeBps: 5,
      notes: "Elevated tail volatility; 5% maintenance margin floor enforced.",
    },
    {
      id: "nvda-0dte-collar",
      name: "NVDA 0DTE Defined-Risk Collar",
      category: "options",
      markPriceUsd: 142,
      maxLeverage: 5,
      maintenanceMarginPct: 10.0,
      funding8hPct: 0.0,
      takerFeeBps: 6,
      notes: "Tokenized equity 0DTE collar sleeve (54% implied vol, capped downside).",
    },
    {
      id: "fed-cut-yes",
      name: "FOMC 25bp Rate Cut (YES)",
      category: "prediction",
      markPriceUsd: 0.62,
      maxLeverage: 1,
      maintenanceMarginPct: 100.0,
      funding8hPct: 0.0,
      takerFeeBps: 2,
      notes: "Binary macro prediction contract; settles $1.00 if YES, $0.00 if NO.",
    },
    {
      id: "eth-staking-etf-yes",
      name: "Spot ETH Staking ETF Approved (YES)",
      category: "prediction",
      markPriceUsd: 0.44,
      maxLeverage: 1,
      maintenanceMarginPct: 100.0,
      funding8hPct: 0.0,
      takerFeeBps: 2,
      notes: "Binary regulatory event contract; full collateral only (1x).",
    },
  ];

  static HEDGE_STRATEGIES = [
    "liquidation-buffer-hedge",
    "funding-carry-neutral",
    "tail-collar-protection",
    "kelly-event-sizing",
  ];

  static LIMITS = {
    minCollateralUsd: 50,
    maxCollateralUsd: 250000,
    maxOpenPaperTickets: 12,
    defaultShockPcts: [-10, -20, -35],
    minKellyFraction: 0.1,
    maxKellyFraction: 1.0,
  };

  static UNSUPPORTED = [
    "Executing real-money trades or connecting to live exchange API keys",
    "Custodying user funds, wallets, or private keys",
    "Providing regulated investment, tax, or legal advice",
    "Submitting live on-chain transactions or sending emails",
  ];

  static SEED_TICKETS = [
    {
      code: "PRD-8K2M",
      traderName: "Chen",
      instrumentId: "btc-perp",
      side: "long",
      collateralUsd: 5000,
      leverage: 5,
      strategy: "liquidation-buffer-hedge",
      note: "Baseline BTC perp stress hedge",
      status: "active",
      createdAt: "2026-12-18",
    },
    {
      code: "PRD-4N9X",
      traderName: "Lin",
      instrumentId: "fed-cut-yes",
      side: "long",
      collateralUsd: 1200,
      leverage: 1,
      strategy: "kelly-event-sizing",
      note: "Quarter-Kelly macro event position",
      status: "active",
      createdAt: "2026-12-18",
    },
  ];

  static byId(instrumentId) {
    return DeskData.INSTRUMENTS.find((item) => item.id === instrumentId) || null;
  }
}
