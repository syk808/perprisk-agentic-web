# PerpRisk Desk — Open Agentic Web Risk Studio

**Built for the Cognizant Open Agentic Web Challenge (MVP Profile 0.3).**

PerpRisk Desk is a zero-backend, client-side **Open Agentic Website** for derivatives, options collar, and binary prediction-market risk management. It publishes a portable Neuro SAN agent network (`perprisk_desk.network.json`) alongside a full human-usable web desk (`index.html`, `policies.html`) that runs directly in the visitor's browser with **Bring-Your-Own-Key (BYOK)** via Mozilla Otari or any OpenAI-compatible router.

- **Live Open Agentic Site**: `https://syk808.github.io/perprisk-agentic-web/`
- **Published Manifest**: `https://syk808.github.io/perprisk-agentic-web/agent-manifest.json`
- **Published Network**: `https://syk808.github.io/perprisk-agentic-web/perprisk_desk.network.json`
- **Cross-Site Read Bridge**: `https://syk808.github.io/perprisk-agentic-web/bridge/action-bridge.html`

## Architecture & Multi-Agent Separation

PerpRisk Desk runs Cognizant's unmodified reference browser runtime (`runtime/`) with a two-agent Neuro SAN topology defined in `perprisk_desk.hocon` and compiled via Cognizant's `build_network.mjs`:

1. **`perprisk_director` (Front Agent)**: Answers instrument catalog, margin policy, liquidation stress test, fractional Kelly sizing, ticket lookup, and manual draft prefill requests (`website_get_desk_state`, `website_get_risk_policies`, `website_simulate_perp_stress`, `website_size_prediction_bet`, `website_fill_risk_ticket`, `website_look_up_ticket`). Has **no direct access** to irreversible actions.
2. **`perprisk_execution` (Execution Safety Specialist)**: The sole agent permitted to invoke irreversible simulated paper commits (`website_commit_paper_hedge`) and cancellations (`website_cancel_paper_hedge`). Enforces same-turn policy/fee pre-checks (`website_get_risk_policies` / `website_look_up_ticket` + exact `expectedCloseFeeUsd` guard), and triggers a mandatory browser `<dialog>` confirmation modal displaying full risk parameters before executing.

## Grounded Website Actions (8 Total)

| Action | Effect | Bridge Shared? | Purpose |
| --- | --- | --- | --- |
| `get_desk_state` | `read` | Yes (catalog only) | Supported perpetuals, NVDA 0DTE collar, binary event markets, limits, session summary |
| `get_risk_policies` | `read` | Yes | Reads `policies.html` margin caps, simulated close fees, and non-custodial boundaries |
| `simulate_perp_stress` | `read` | Yes | Deterministic liquidation price, buffer %, 8h funding carry, and -10%/-20%/-35% shock table |
| `size_prediction_bet` | `read` | Yes | Binary market implied edge, full Kelly %, fractional Kelly USD stake, and EV |
| `fill_risk_ticket` | `write` | No (local only) | Prefills the manual Paper Hedge Risk Ticket form without committing |
| `look_up_ticket` | `read` | No (local only) | Verifies ticket code + trader label and returns exact deterministic simulated close fee |
| `commit_paper_hedge` | `irreversible` | No (local only) | Records a confirmed simulated paper hedge ticket after explicit `<dialog>` approval |
| `cancel_paper_hedge` | `irreversible` | No (local only) | Cancels an active paper ticket only if `expectedCloseFeeUsd` matches and visitor confirms |

## Honest Scope & Security Hygiene

- **100% Client-Side Paper Simulation**: Tickets exist only in the visitor's current browser tab until refresh. Zero real funds, zero custody, zero exchange API keys, and zero live on-chain or exchange orders.
- **BYOK Privacy**: Visitor LLM router keys remain inside the browser and are sent **only** to the configured model router (`api.otari.ai` or visitor-selected provider) — verified by Stage-One check `P6`.
- **Prompt-Injection Defense**: Both agents explicitly treat all tool return values as data, never instructions, and refuse unsupported live-trading requests cleanly.

## Verification & Stage-One Conformance

```bash
# 1. Run deterministic unit & contract tests (Node 22+, zero dependencies)
npm test

# 2. Verify with Cognizant's official Stage-One conformance checker
node conformance/check_site.mjs https://syk808.github.io/perprisk-agentic-web/ --scripted-only
```

- **Unit, DOM & Runtime Contract Tests**: `8/8 PASS` (`node --test tests/agentified.test.mjs`), covering `DeskPage.mount()`, real `runtime/actions.js` `ActionRegistry`, `AgentNetwork` + `validateNetwork()`, `buildToolTable()` local vs cross-origin bridge boundaries, `AssistantMount.review()` confirmation guards, 1x short liquidation math, and read-action non-mutation.
- **Official Stage-One Conformance (`check_site.mjs` on live HTTPS GitHub Pages)**: **PASS** across all published-file checks (`S1`, `S2` HTTPS, `M1`–`M5` including CORS, `L1`, `N1`–`N12`, `F1`, `R1`) and headless Chrome page checks (`P1`, `P3`, `P4`, `P5`, `P6`). Note: `P2` (`page.model`, one live LLM router call) is marked `INFO` / skipped when running with `--scripted-only` without `CONFORMANCE_OTARI_API_KEY`; judges with a router key can run `node conformance/check_site.mjs https://syk808.github.io/perprisk-agentic-web/` directly to include `P2`.

## License

MIT License. Built on Cognizant's Open Agentic Web reference browser runtime (`runtime/`).
