# Specification Quality Checklist: Healing Pickups and Screen-Fair Combat

**Purpose**: Validate specification completeness and quality before proceeding to planning
**Created**: 2026-12-04
**Feature**: [spec.md](../spec.md)

## Content Quality

- [x] No implementation details (languages, frameworks, APIs)
- [x] Focused on user value and business needs
- [x] Written for non-technical stakeholders
- [x] All mandatory sections completed

## Requirement Completeness

- [x] No [NEEDS CLARIFICATION] markers remain
- [x] Requirements are testable and unambiguous
- [x] Success criteria are measurable
- [x] Success criteria are technology-agnostic (no implementation details)
- [x] All acceptance scenarios are defined
- [x] Edge cases are identified
- [x] Scope is clearly bounded
- [x] Dependencies and assumptions identified

## Feature Readiness

- [x] All functional requirements have clear acceptance criteria
- [x] User scenarios cover primary flows
- [x] Feature meets measurable outcomes defined in Success Criteria
- [x] No implementation details leak into specification

## Notes

- Validated in one pass, 2026-12-04. All design decisions came from the user's accepted design talk (2026-12-03); no
  clarification questions remain.
- Project terms kept on purpose, as in earlier specs: "pure game rules" (FR-008, constitution IX), "mid-run save"
  (FR-017), `docs/vision.md` (FR-030). They state constraints, not a design.
- Defaults chosen without asking (listed in Edge Cases / Assumptions): minimum landing distance about 100 px when 300 px
  does not fit; the cap of 3 counts meat only (an elixir always drops); a dev time jump skips the passed entries; healing
  on the ground and schedule progress survive a resume; heal feedback = pickup vanishes, HP bar rises, short green effect.
- Icons (meat, elixir) are an open art task for the plan (FR-026, FR-027).
- Revision 1 (2026-12-04, user feedback at the Phase A gate) re-validated, all items pass: healing is eaten even at full
  HP (FR-014); meat lands 300 to 600 px away and may be off screen (FR-007); new stories 3 and 4: attacks choose targets
  only inside the visible view (FR-019 to FR-021), every spawn starts 0 to 100 px outside the view, the ring follows the
  view, the boss starts in view (FR-022 to FR-025). Defaults taken: the 600 px upper bound; no off-screen marker for
  meat; area/orbit/swing attacks and shots in flight unchanged; enemy counts and balance unchanged.
- Revision 2 (2026-12-04, user feedback at the Phase A gate) re-validated, all items pass: meat lands anywhere on the
  walkable field (seeded), on no object, at least about 100 px from the hero (FR-007, SC-003); enemies may start inside
  the view or up to 100 px off screen, at least 220 px from the hero (FR-022), the ring is an oval in that area (FR-023).
  Defaults taken: "objects" = rocks, props, chests, gear, coin piles, other pickups; the 220 px minimum is today's value;
  no new spawn effect for enemies that appear on screen.
