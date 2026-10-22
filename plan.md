---
name: Gem Survivor Architecture Plan
overview: Mobile-first bullet-heaven (Vue 3 + TSX + Emotion + Phaser 4).
todos:
  - id: m0-m14
    content: "Core Engine, Combat, Meta-progression, UX, and Glow System"
    status: completed
  - id: m15-hero-system
    content: "M15: Hero System — Warrior / Mage / Archer archetypes and special skills"
    status: in-progress
  - id: m16-cloud-sync
    content: "M16: Cloud Sync & Authentication — NestJS auth bridge"
    status: pending
  - id: m17-mobile
    content: "M17: Mobile Packaging — Capacitor iOS/Android"
    status: pending
isProject: false
---

# Gem Survivor — Focused Implementation Plan

## 0. Tech Stack & Assumptions

- **Game Engine:** Phaser 4 (Arcade Physics).
- **UI Shell:** Vue 3 (TSX) + Emotion (Object Notation).
- **Bridge:** Typed event bus (`PhaserBridge.ts`) as the single lane between UI and Gameplay.
- **Persistence:** Capacitor Preferences (localStorage fallback).

## 15. M15 — Hero System (Current)

### 15.1 Archetypes & Special Skills

- **Warrior:** High HP/DEF. Skill: _Titan’s Cleave_ (360° AoE + Knockback).
- **Archer:** High Spd/ASPD. Skill: _Arrow Storm_ (360° rapid bursts).
- **Mage:** High ATK/Crit. Skill: _Void Blink_ (Targeting Mode + Teleport + AoE Blast).

### 15.2 State & Progression

- **Isolated Skill Trees:** Tracked per-hero in `SaveFileV1`.
- **Hero XP:** Earned per run (1,000 XP per level, levels 1-50); each level above 1 adds the hero's `levelGrowth` stat gains.
- **Shared Inventory:** Gear is global; `useCharacterStats` merges Hero Base + Hero Level + Gear + Skill Tree.

### 15.3 UI Integration

- **HeroSelectCarousel:** Compact selection in HomeView with level and XP display; stats (including the level contribution) are shown in the Character tab.
- **HudLayer:** Special Skill button with 5s cooldown and visual sweep.

## 16. M16 — Backend & Authentication; Server-Owned State (feature 007, shipped)

- **Backend:** NestJS (`server/`), Postgres via Drizzle; client API modules in `src/api`.
- **Auth:** `useAuth` composable; every device gets a guest account automatically; guests upgrade to email accounts.
- **State:** The server owns player state and runs (all changes are server actions with idempotency keys). `useGameState` holds a copy filled from server responses. There is no local save and no whole-save sync (the earlier last-write-wins draft is replaced). Run rewards are claimed from the server during a run. See `specs/007-server-owned-state/`.

## 17. M17 — Mobile Packaging

- **Capacitor:** iOS/Android projects.
- **Native Features:** Orientation lock (Portrait), Haptics, Splash Screen.

## 18. Key Risks

- **Layered Animation Sync:** Ensuring 5-6 layers (Paper Doll) sync frames at 120Hz.
- **Context Debt:** Keep `plan.md` lean to save tokens.
- **Offline Reliability:** Game must remain 100% playable without network.
