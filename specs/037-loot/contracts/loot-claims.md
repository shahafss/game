# Contract: chest piece claims and direct credits (feature 037)

## POST /runs/:runId/claims (changed)

Request body (`RunClaimDto`):

```json
{ "kind": "miniChest", "index": 4, "piece": 2, "stageTimeMs": 412000 }
```

- `piece` is required when `kind` is `chest` or `miniChest` (integer 0..15), and must be absent for other kinds
  (400 `VALIDATION` otherwise).
- All pieces of one chest must carry the same `stageTimeMs`: a piece whose `stageTimeMs` differs from an already
  claimed piece of the same `(run, kind, index)` is refused (409 `CLAIM_REFUSED`, rule `chest_piece_time_mismatch`,
  review flag; dev runs not flagged).
- Acceptance and limits: as today (run active or ended < 24 h, stage time rules, chest index limits), plus
  `piece < chestPieces(rollChestByIdentity(...)).length`, else 409 `CLAIM_REFUSED` with a review flag
  (rule `chest_piece_out_of_range`; dev runs not flagged).
- Response (`RunClaimResponse`, unchanged shape) for one piece:
  - gear piece → `items: [item]`, gold 0, diamonds 0, materials {}
  - material unit → `materials: { <id>: 1 }`
  - gold piece → `gold: applyGoldBonus(amount, run goldBonus)`
  - diamond piece → `diamonds: amount`
- A repeat `(run, kind, index, piece)` answers the stored grant with `repeat: true`.
- Run result `loot` sums all claims as today.

## Bridge: run:loot-collected (changed)

- Added optional `direct?: true`. Set only when the game credited loot that had no room on the ground (kill drop or
  chest piece). Never set by a ground pickup or the victory force-credit.
- A chest opening emits nothing. A chest piece pickup emits `claims: [{kind, index, piece, stageTimeMs}]` and its
  content in `items` / `materials` / `gold` / `diamonds`.

## Pickup lines (Vue)

- Source: `run:loot-collected` with `direct: true`. One line per item, per material id (" ×N" appended when N > 1), per
  gold and diamond amount.
- Text: `"+ " + groundLabelName(art)` in `groundLabelColor(art)` (`src/itemArt/aura.ts`), except gold and diamonds:
  "+ 184 Gold", "+ 3 Diamonds". Examples: "+ Plate Helm +3" (rarity colour), "+ Medium Upgrade Scroll",
  "+ Enhancement Stone ×2".
- Life: 2,000 ms fade; at most 4 lines; `pointer-events: none`; cleared on `run:ended` and unmount.
