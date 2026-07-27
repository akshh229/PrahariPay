# PrahariPay — Paper Figures

Vector-figure sources for `PrahariPay_Research_Paper.md`. The ASCII diagrams in
the paper are placeholders; render these to SVG/PNG for a submission-quality PDF.

## Figure inventory

| File | Tool | Figure | Paper section |
|------|------|--------|---------------|
| `01_architecture.mmd` | Mermaid | System architecture (3 tiers) | §3.1 |
| `02_sync_sequence.mmd` | Mermaid | Offline→mesh→reconciliation sequence | §3.3 |
| `03_reconciliation_flow.mmd` | Mermaid | Reconciliation decision flowchart | §5.1 |
| `04_er_model.mmd` | Mermaid | Entity-relationship (10 tables) | §4.2 |
| `05_recovery_fsm.mmd` | Mermaid | Guardian recovery state machine | §6.5 |
| `06_loan_fsm.mmd` | Mermaid | Loan application state machine | §6.5 |
| `07_gossip_mesh.dot` | Graphviz | Gossip mesh + reconstruction | §8 |
| `08_risk_weights` | matplotlib | Risk-factor weight bar chart | §5.1 / Appx B |
| `09_confidence_bands` | matplotlib | Credit confidence band ladder | §5.4 / Appx C |
| `10_roc[_demo]` | matplotlib | Fraud classifier ROC (from harness) | §10.1 |

## Rendering

### Mermaid (`.mmd` → `.svg`)

```bash
npm install -g @mermaid-js/mermaid-cli      # provides `mmdc`
cd docs/figures
for f in *.mmd; do mmdc -i "$f" -o "${f%.mmd}.svg"; done
```

Or paste any `.mmd` file into <https://mermaid.live> for a quick preview.

### Graphviz (`.dot` → `.svg`)

```bash
# install graphviz (apt: graphviz, brew: graphviz, choco: graphviz)
cd docs/figures
dot -Tsvg 07_gossip_mesh.dot -o 07_gossip_mesh.svg
dot -Tpng -Gdpi=160 07_gossip_mesh.dot -o 07_gossip_mesh.png
```

### matplotlib data figures (`plot_results.py`)

```bash
pip install matplotlib
cd docs/figures

# static figures (no data needed):
python plot_results.py --static          # → 08_risk_weights, 09_confidence_bands

# ROC from a real harness run:
cd ../../backend
python -m evaluation.eval_reconciliation --n 40 --runs 5 \
    | grep '^JSON:' | sed 's/^JSON: //' > ../docs/figures/recon.json
cd ../docs/figures
python plot_results.py --roc recon.json   # → 10_roc

# preview the ROC style without running the harness:
python plot_results.py --demo             # → 10_roc_demo
```

## Embedding in the paper

Replace an ASCII block with, e.g.:

```markdown
![System architecture](figures/01_architecture.svg)
```

For LaTeX/Pandoc export, SVGs embed cleanly; use the `.png` variants if your
toolchain needs raster.

## BLE mesh field-test protocol (§10.2 — no figure, needs hardware)

The mesh metrics cannot be simulated (BLE peripheral role is unavailable in Expo
Go / emulators). Protocol to collect them on ≥3 physical Android dev-client
devices:

1. Build a dev-client (`npx expo run:android`) on devices D1, D2, D3.
2. **Delivery ratio:** D1 pays an amount only reachable via a relay hop through
   D2 to D3 (place D1 and D3 out of direct BLE range). Repeat 20× at
   `relay_ttl ∈ {1,2,3}`; record fraction delivered.
3. **Hop latency:** log `broadcast` and `p2p_received_at` timestamps
   (already stored by `p2pService.js`); report per-hop deltas.
4. **Reconstruction rate:** after a payment, wipe D1's ledger before it syncs;
   bring D2/D3 online; verify `/gossip/reconstruct/{tx_id}` returns the tx.
   Vary peer count k = 1..3.
5. Report mean ± sd over ≥10 runs per condition.
