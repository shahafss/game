# Specification Quality Checklist: Combat rules

**Purpose**: Validate specification completeness and quality before proceeding to planning
**Created**: 2026-11-16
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

- The formulas (damage taken, crit cap) are game rules the player sees, not implementation details.
- FR-015, FR-023 and FR-024 name the shared rules layer, architecture D12 and the Unity records because the feature's
  purpose is alignment with the Unity plan; they say where a rule must hold, not how to build it.
- No clarification questions: K = 100, the 50% cap, XP carry-over and the bow/staff rule were decided by the user
  (2026-11-10, 2026-11-12). Revised at the plan gate 2026-11-16 by the user: no Mage compensation for the cap (the
  conversion of option A is dropped) and one crit roll per enemy hit (FR-025).
- Validated in one pass, 16/16.
