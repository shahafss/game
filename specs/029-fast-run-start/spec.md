# Feature Specification: Fast Run Start and Return

**Feature Branch**: `029-fast-run-start` (from `dev`, after 028 was merged)

**Created**: 2026-11-08

**Status**: Draft

**Input**: User description: "Feature 029: Fast run start and return (load-delay fix). Start Battle and Return to Camp freeze the game for seconds on the phone. Make both fast, show a loading state on Start Battle, and cut the extra connection checks the browser makes before each server call. No gameplay change."

## Background: what the phone profile showed

Measured on the user's iPhone (iOS 26.6) on 2026-11-07, with a production build against a local server, three runs:

| Moment | Today | Where the time goes |
|---|---|---|
| Return to Camp (every time) | 2.5–2.7 s, screen frozen | 2.5 s tearing down the battlefield's prepared objects; the lobby itself appears in 0.05–0.16 s |
| Start Battle (2nd and later starts) | 1.1–1.2 s | 0.8 s preparing the battlefield's objects (XP gems 0.46 s, projectiles 0.15 s, enemies 0.07–0.1 s); server answer 0.1 s locally; first frame 0.1 s |
| Start Battle (1st start after opening the app) | 4.4 s | 2.5 s tearing down the idle battlefield that was already prepared when the app opened, 0.8 s preparing it again, 0.9 s for the first frame |

Every run prepares objects up to the full crowd limits (3,000 enemies, 6,000 XP gems, 3,000 projectiles), and every return tears all of them down. On production each server call also costs about 0.6–0.8 s, partly because the browser repeats a connection check (a preflight) before every call.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Return to Camp is immediate (Priority: P1)

After a run ends (victory, death or surrender), the player taps **Return to Camp** on the results screen and the lobby appears right away, without a frozen screen.

**Why this priority**: it is the longest freeze (2.5 s) and happens after every run; the tap looks ignored, which feels broken.

**Independent Test**: finish a run on the phone, tap Return to Camp, and time from the tap to the lobby being drawn.

**Acceptance Scenarios**:

1. **Given** the results screen after a victory, death or surrender, **When** the player taps Return to Camp, **Then** the lobby is drawn within the SC-001 target and responds to touch.
2. **Given** the player returned to the lobby, **When** they start another run, **Then** the new run starts clean: no enemies, gems, projectiles, effects, timers or HUD values carried over from the previous run.
3. **Given** a run ended with a large crowd on screen (near the 3,000 enemy limit), **When** the player returns to camp, **Then** the return is still within the SC-001 target.

---

### User Story 2 - Start Battle is fast on every start (Priority: P1)

The player taps **Start Battle** and the fight appears quickly, on the first start after opening the app as well as on later ones.

**Why this priority**: every run begins here; the first start after opening the app is the slowest moment in the game (4.4 s).

**Independent Test**: open the app on the phone, tap Start Battle, and time from the tap to the first fight frame; repeat for a second and third start.

**Acceptance Scenarios**:

1. **Given** the app was just opened and the lobby is shown, **When** the player taps Start Battle, **Then** the first fight frame is drawn within the SC-002 target (client work), plus the server's answer time.
2. **Given** the player has already played a run this session, **When** they tap Start Battle again, **Then** the first fight frame is drawn within the SC-002 target, plus the server's answer time.
3. **Given** a run is in progress, **When** the crowd grows towards its limit, **Then** play stays as smooth as today (no new stutter while the crowd grows).

---

### User Story 3 - Start Battle shows that it is working (Priority: P2)

While the start request is on its way to the server, the Start Battle button shows a loading state, and further taps start nothing.

**Why this priority**: even when the client work is fast, the server answer on production takes most of a second; the player needs to see the tap was taken.

**Independent Test**: slow the connection, tap Start Battle, and check the button's loading state and that a second tap sends nothing.

**Acceptance Scenarios**:

1. **Given** the lobby, **When** the player taps Start Battle, **Then** the button changes to a loading state on the next drawn frame and stays in it until the run starts or the start fails.
2. **Given** the button is in its loading state, **When** the player taps it again, **Then** no second start is sent.
3. **Given** the start fails (refused, no connection, a run already active), **When** the failure arrives, **Then** the button returns to its normal state and the existing message or dialog appears as today.

---

### User Story 4 - Fewer repeated connection checks on production (Priority: P3)

Server calls from the game skip the browser's repeated connection check (preflight) when the browser has made one recently, so each call takes one round trip instead of two.

**Why this priority**: it shortens every server call (start, heartbeats, claims, end), but it is a smaller, independent saving.

**Independent Test**: on the deployed site, make two calls to the same endpoint and method within a minute and check that only the first one is preceded by a preflight.

**Acceptance Scenarios**:

1. **Given** the game made a server call less than the allowed caching time ago, **When** it makes another call of the same kind, **Then** a repeated call to the same endpoint and method within 10 minutes sends no new preflight (calls to a different URL, such as a new run's first heartbeat, still have one).
2. **Given** an origin that is not allowed today, **When** it calls the server, **Then** it is still refused exactly as today.

---

### Edge Cases

- **Resume from a saved mid-run snapshot**: a resumed run restores enemies, gems and loot as today and starts within the SC-002 target.
- **Restart from the pause menu**: abandons the run and starts a new one; the new run starts clean (as in Story 1, scenario 2) and within the SC-002 target.
- **Death and victory**: the dying phase, the results screen and its reveal timing behave as today.
- **Connection lost or session ended mid-run**: the run pauses and resumes as today.
- **Start refused or run active elsewhere**: no battlefield is shown, the lobby stays usable, and the loading state ends (Story 3).
- **Two quick taps on Return to Camp**: the lobby appears once; nothing breaks.
- **Many runs in one session**: memory use and start/return times stay the same after, for example, ten runs in a row (no leak from objects kept between runs).
- **Opening the app**: the app does not take noticeably longer to reach the lobby than today.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Return to Camp MUST draw the lobby within the SC-001 target on the reference phone, for any crowd size up to the limits.
- **FR-002**: Start Battle MUST draw the first fight frame within the SC-002 target of client work on the reference phone, on the first start after opening the app and on every later start, including resume and pause-menu restart.
- **FR-003**: Every new run MUST start from a clean battlefield: nothing from an earlier run (enemies, gems, projectiles, chests, effects, damage numbers, obstacles, timers, input state, HUD values) may carry over.
- **FR-004**: Gameplay MUST NOT change: crowd limits (3,000 enemies, 6,000 gems, at least 1,024 projectiles), spawn behaviour, drops, stats and balance stay as they are.
- **FR-005**: Play during a run MUST be at least as smooth as today, including while the crowd grows towards its limits; no new stutter may be introduced.
- **FR-006**: Opening the app MUST NOT take noticeably longer than today to reach the lobby.
- **FR-007**: The Start Battle button MUST show a loading state from the tap until the run starts or the start fails, and MUST NOT send a second start while in that state.
- **FR-008**: Return to Camp MUST show a loading indication only if it cannot meet the SC-001 target; if it meets the target, no indication is added.
- **FR-009**: The server MUST let browsers cache their preflight check for the allowed origins (for example for 10 minutes, the longest some browsers accept), so repeated calls skip it; the allowed origins and headers stay exactly as today.
- **FR-010**: Memory use and start/return times MUST NOT grow over many runs in one session.
- **FR-011**: Resume, pause-menu restart, death, victory, surrender, connection loss and session end MUST keep working as today.

### Key Entities

- **Battlefield objects**: the prepared enemies, XP gems, projectiles and effects a run uses. Today they are prepared for each run up to the crowd limits and torn down at its end; this feature changes when they are prepared and torn down, not what they are or how many a run can use.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: On the reference phone, the lobby is drawn within **0.5 s** of tapping Return to Camp, in each of three runs (today 2.5–2.7 s).
- **SC-002**: On the reference phone, the first fight frame is drawn within **0.5 s** of client work after the tap on Start Battle (time waiting for the server excluded), on the first start after opening the app and on the next two starts (today 4.4 s first, 1.0–1.1 s later).
- **SC-003**: During a run that reaches a large crowd, frame rate on the reference phone is no worse than today.
- **SC-004**: On the deployed site, a repeated call to the same endpoint and method within 10 minutes has no preflight before it.
- **SC-005**: After ten runs in a row in one session, start and return times are still within SC-001 and SC-002 (measured on the Mac; the phone confirms three).

## Assumptions

- **Reference phone and method**: the user's iPhone (iOS 26.6), Low Power Mode off, measured the same way as the 2026-11-07 profile: temporary timing marks in a production build served to the phone from the Mac, removed afterwards. The user runs the final measurement.
- **One-time work may move**: preparing objects once (for example while the app opens, behind the existing loading screen, or in small pieces while the player is in the lobby) is acceptable, as long as opening the app is not noticeably slower (FR-006) and runs are not less smooth (FR-005).
- **Server answer time is outside SC-002**: on production the start request still costs network time; Story 3's loading state covers it.
- **Railway region (note, out of scope)**: the production server appears to be far from Railway's edge in Amsterdam. Moving the service to an EU region would roughly halve every server call; it is a manual change in Railway's settings, not part of this feature.
- **Out of scope**: splitting the 2 MB JavaScript bundle, asset download size and first-time asset downloads, and any gameplay or balance change.
- **Data**: no player-state or save change; nothing to migrate.
