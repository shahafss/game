# Modular Weapon Attack System

**Objective:** Implement a modular, weapon-based "Basic Attack" system that decouples attack logic from the Hero entity.

---

### 1. Context & Architecture

Please read `CLAUDE.md` for coding standards and `ARCHITECTURE.md` for the project structure and event lifecycle before starting.

- **Vue Layer:** Owns the `equippedWeapon` data in `useGameState`.
- **Bridge:** Passes the weapon data to Phaser during the `cmd:start-run` event.
- **Phaser Layer:** Must interpret the weapon type and execute the corresponding attack logic in the `RunScene` update loop.

---

### 2. Phase 1: Data & Type Definitions

1. **Update `src/types/item.ts`**:
   - Add a `WeaponType` enum: `SWORD`, `BOW`, `STAFF`, `NONE`.
   - Update the `Item` interface to include an optional `weaponType: WeaponType`.
2. **Update `src/data/items.catalog.ts`**:
   - Assign the correct `WeaponType` to all existing weapons in the catalog.
3. **Update `src/types/events.ts`**:
   - Ensure the `cmd:start-run` payload includes the `weaponType` and relevant weapon stats (damage, cooldown, range).

---

### 3. Phase 2: The Attack Systems (Phaser)

Create or update logic in `src/game/systems/` to handle 4 distinct attack patterns using a Strategy Pattern or similar modular approach:

1. **`ProjectileAttack` (BOW)**:
   - **Logic:** Find the closest enemy in range.
   - **Action:** Fire a projectile from the existing pool towards that target.
   - **Stats:** Affected by `projectileCount` and `piercing`.

2. **`MeleeCleave` (SWORD / PUNCH)**:
   - **Logic:** Create a semi-circle (Arc) or Circle overlap area in front of the player.
   - **Action:** Apply damage and a `knockback` force to all enemies inside the area.
   - **Difference:** **Sword** has medium range/arc. **Punch** (Fallback for `NONE`) has very short range and small arc.

3. **`HitscanLightning` (STAFF)**:
   - **Logic:** Instant hit (no projectile). Find the closest enemy in a large radius.
   - **Action:** Apply damage instantly and trigger a "Lightning Bolt" visual effect (line between player and enemy).
   - **Bonus:** If `projectileCount > 1`, chain to the next closest enemy.

---

### 4. Phase 3: Hero-Weapon Synergy (The Passive System)

In the `RunScene` initialization or via a dedicated `StatSystem`:

- Implement a **Synergy Check**: Compare `selectedHeroId` with the `equippedWeapon.type`.
- **Logic Examples**:
  - `Archer` + `BOW` -> `stats.piercing += 1`
  - `Warrior` + `SWORD` -> `stats.attackSpeed *= 1.2`
  - `Mage` + `STAFF` -> `stats.projectileCount += 1` (Two lightning bolts)

---

### 5. Phase 4: Integration in `RunScene.ts`

1. **Setup:** In `create()`, initialize a `BasicAttackTimer` based on the weapon's `cooldown`.
2. **Update Loop:**
   - Check if the timer is ready.
   - Identify the `currentAttackPattern` based on the weapon type.
   - Execute the attack and reset the timer.
3. **Visuals:** Trigger the correct animation/effect for the attack.

---

### Technical Requirements:

- **Performance:** Ensure Melee/Hitscan checks don't iterate over all enemies unnecessarily (use Phaser's spatial search/physics groups).
- **Clean Code:** Keep `RunScene.ts` clean by delegating to specialized systems.
- **Standards:** Use English comments, strict TypeScript, and absolutely no `any`. Refer to `CLAUDE.md` for all style guidelines.
