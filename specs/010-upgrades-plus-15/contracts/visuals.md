# Contract: glow steps and hero aura (feature 010)

The values below are the starting design. The user approves the look at Phase D (FR-011, FR-015, SC-007, SC-008). Tuning a value during implementation is fine if the ordering rules at the end still hold. All values live in `src/styles/tokens.ts` (pure, shared by Vue and Phaser).

## Glow steps (`GLOW_STEPS`, levels +6 to +15)

No glow at +0 to +5. Each step has a colour, a CSS glow (box-shadow blur/spread in rem plus a pulse period) and pulse values (`scaleMul`, `alphaMin`, `alphaMax`, `durationMs`). Since R12, `scaleMul`/`alphaMax` drive the lobby tile glow, `alphaMin` the paper-doll copy's pulse floor, and `durationMs` the in-run outline tween; the in-run halo sprite is gone.

| Level | Colour | CSS blur / spread (rem) | CSS pulse (s) | Phaser scaleMul | alpha min–max | duration (ms) |
|---|---|---|---|---|---|---|
| +6 | `#4488FF` blue | 0.50 / 0.10 | static | 1.08 | 0.40–0.55 | 1300 |
| +7 | `#33AAFF` azure | 0.65 / 0.13 | 2.4 | 1.10 | 0.45–0.62 | 1200 |
| +8 | `#22CCEE` cyan | 0.80 / 0.16 | 2.2 | 1.13 | 0.50–0.68 | 1100 |
| +9 | `#22DD99` jade | 0.95 / 0.20 | 2.0 | 1.16 | 0.54–0.73 | 1000 |
| +10 | `#AA55FF` purple | 1.10 / 0.24 | 1.8 | 1.19 | 0.58–0.78 | 900 |
| +11 | `#CC44FF` violet | 1.30 / 0.28 | 1.6 | 1.22 | 0.62–0.82 | 800 |
| +12 | `#FF44CC` magenta | 1.50 / 0.32 | 1.45 | 1.26 | 0.66–0.86 | 700 |
| +13 | `#FF8833` ember | 1.75 / 0.38 | 1.3 | 1.30 | 0.70–0.89 | 600 |
| +14 | `#FFCC22` gold | 2.00 / 0.44 | 1.15 | 1.35 | 0.75–0.93 | 520 |
| +15 | `#FFF2A0` radiant | 2.40 / 0.52, plus a second outer ring (gold, twice the blur) | 1.0 | 1.40 | 0.80–0.97 | 450 |

API:

- `getGlowStep(level): GlowStep | null`: `null` below +6. Levels above 15 clamp to +15.
- `getGlowStyle(level): string`: a precomputed Emotion class per step, or the empty class.
- `GLOW_STEPS`: the exported step table (one `GlowStep` per level +6 to +15). The run's hero outline reads it through `HeroItemGlow` instead of a Phaser config function (`getGlowConfig` was removed in T019).
- `getHeroItemGlowStyle(level): string`: the paper-doll outline class; see "Item glow on the hero" below.

Anvil success flash: below +6 it uses the neutral `ANVIL_FLASH_NEUTRAL` (`rgba(232, 227, 208, 0.7)`); from +6, the level's glow colour (user decision, 2026-10-19).

## Item glow on the hero (weapon and armor outline, R12, 2026-10-20)

The equipped weapon and armor glow along their own outline, each in its own level's step, in the run and on the paper doll's hero picture. Two fields are added to each `GLOW_STEPS` entry. Starting values (tunable at Phase D while the ordering rules hold):

| Level | Phaser `outlineStrengthMin`–`Max` (Glow filter `outerStrength`) | CSS `outlineRem` (drop-shadow radius) |
|---|---|---|
| +6 | 1.0–1.5 | 0.15 |
| +7 | 1.3–1.9 | 0.18 |
| +8 | 1.6–2.3 | 0.21 |
| +9 | 1.9–2.7 | 0.25 |
| +10 | 2.2–3.1 | 0.29 |
| +11 | 2.5–3.5 | 0.33 |
| +12 | 2.8–3.9 | 0.38 |
| +13 | 3.1–4.3 | 0.44 |
| +14 | 3.5–4.8 | 0.50 |
| +15 | 4.0–5.5 | 0.60 |

- Run: an internal Phaser 4 `Glow` filter (quality 6, distance 10, padding override `null`; Glow `scale` = `1 / WEAPON_SPRITE_SCALE` for the weapon and 1 for the armor, so both look equally thick at the same level) in `phaserColor`, `outerStrength` tweened yoyo between the step's min and max over `durationMs` (it pulses at every step, faster and stronger at higher levels); weapon and armor independent. The armor sub-container is sized before `enableFilters()`. Each filter covers only its object's bounds plus padding (bounds check in R12); the fallback is the 8-offset-copy silhouette described there.
- Paper doll: `getHeroItemGlowStyle(level)` in `tokens.ts` returns one precomputed class per step (empty below +6) with `filter: drop-shadow(0 0 {outlineRem}rem {colour}) drop-shadow(0 0 {outlineRem / 2}rem {colour})`, applied to a copy of whatever the part draws (PNG, icon component or SVG fallback) under the plain content; the copy's opacity pulses from `alphaMin` to 1 over the step's CSS pulse (static at +6). One precomputed class per step. The part carries `data-glow-step="6"` … `"15"`, absent below +6.
- Helmet, gloves, boots, amulet and rings never glow on the hero. Lobby item tiles keep their frame glow (above) unchanged.

## Hero aura (`AURA_STEPS`, steps +11 to +15)

The aura covers the whole hero: in the run, one additive `glow_mask` sprite behind every layer; in the lobby, a radial gradient behind the paper-doll composite.

| Step | Colour (inner → outer) | Run: scale × hero size | Run: alpha min–max | Run: pulse (ms) | Lobby: size (% of figure) | Lobby: opacity min–max | Lobby: pulse (s) |
|---|---|---|---|---|---|---|---|
| +11 | `#CC44FF` → transparent | 1.6 | 0.25–0.40 | 1600 | 120% | 0.30–0.45 | 2.4 |
| +12 | `#FF44CC` → transparent | 1.8 | 0.30–0.48 | 1400 | 130% | 0.35–0.52 | 2.1 |
| +13 | `#FF8833` → `#CC44FF` | 2.0 | 0.35–0.56 | 1200 | 140% | 0.40–0.60 | 1.8 |
| +14 | `#FFCC22` → `#FF8833` | 2.2 | 0.42–0.65 | 1000 | 150% | 0.48–0.70 | 1.5 |
| +15 | `#FFF2A0` → `#FFCC22` | 2.5 | 0.50–0.78 | 800 | 165% | 0.55–0.85 | 1.2 |

The lobby layer exposes `data-aura-step="11"` … `"15"` (absent when there is no aura) for tests.

## Ordering rules (unit-tested)

- Glow: for every two adjacent steps, the higher one has a larger blur, spread, `scaleMul` and `alphaMax`, and a pulse no slower than the step below. The colours differ.
- Aura: the same rule over scale, alpha, size, opacity and pulse.
- Hero item glow: `outlineStrengthMin`, `outlineStrengthMax` and `outlineRem` rise strictly from step to step, and `outlineStrengthMin < outlineStrengthMax` within a step.
- Only `transform` and `opacity` (CSS) and tweened `scale`/`alpha` or a Glow filter's `outerStrength` (Phaser) are animated (Principle V). The run builds sprites and filters only on a step change, never per frame.
