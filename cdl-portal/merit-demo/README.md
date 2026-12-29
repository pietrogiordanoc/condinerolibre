# CDL Merit / Talent Hunter — isolated test branch
Prototype path: `/cdl-portal/merit-demo/`. No existing code or routes changed.
Run `node --test cdl-portal/merit-demo/audit.test.mjs`; serve the repository root with a local static server.
This prototype is **synthetic and not a trading account**. It supports the subscriber route and the external candidate's history or express route, sample scenarios and a transparent audit. No user identity, real balance, API, payment, account creation, credentials or evaluation award is connected.
Rules (5% profit, 3% daily loss from day-start balance, 6% static loss, 5 traded days, snapshot freshness) are illustrative only. Provider-specific timezone, equity baseline, fees, open positions, cashflows, allowed products, resets, actual attempt policy and other rules are not finalized. Snapshots alone do not prove continuous compliance. A real program requires authoritative read-only feed, provider agreement/data licensing, user consent, integrity checks and reconciliation, independent review and no automated award when evidence is incomplete.
Production changes require review; do not merge until authorized.
