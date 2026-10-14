# Feature Specification: Backend & Player Accounts

**Feature Branch**: `006-backend-auth`

**Created**: 2026-10-13

**Status**: Approved (2026-10-13); amended in Phase B with the user's session decisions (2026-10-13)

**Input**: User description: "M16 part (a): Backend + Authentication for Gem Survivor. Add a backend server in this monorepo (a `server/` directory, NestJS, hosted on Railway with Postgres) plus a client-side auth layer (Axios client in `src/api/`, a `useAuth` composable storing the session token in Capacitor Preferences). Sign-in methods in this feature: email/password accounts and guest accounts. On first launch, whenever the device is online, the game automatically creates a guest account and remembers it, so the player is never asked again whether to play as a guest. A guest can later upgrade to an email/password account and keep the same identity. Login is optional: the game stays 100% playable offline and without any account; players without a cloud-backed identity are told that their progress is not saved to the cloud. Magic link, Google and Apple sign-in are out of scope (a later feature). Cloud save sync is out of scope (feature 007): it covers uploading/downloading SaveFileV1 including activeRun, whole-save last-write-wins with an overwrite warning, asking the player on first login when local progress exists, and server-side anti-cheat sanity checks. Save-file types should be shareable between client and server. Must respect the constitution: offline playability, backward-compatible saves, persistence only through useGameState, and the Phaser/Vue bridge rules." Clarified 2026-10-13: email verification and forgot-password are in scope, sent through Resend; a guest account is NOT created automatically, only when the player selects "Continue as guest" (this replaces the automatic guest creation in the input); after sign-out the device stays with no account; players can delete their account in this feature; "Continue as guest" is offered on a welcome screen shown once on first launch (with sign in, create account and play without account) and afterwards only on the account screen. Updated during planning (2026-10-13, user decisions): email/password sessions expire after 14 days without use or 90 days after sign-in; guest sessions never expire on a schedule; guests cannot sign out (they can upgrade, delete, or sign in to another account after a warning that offers "Add email first"; a guest left this way is deleted on the server); sign-out ends this device's session immediately, while password reset, deletion and detected credential theft end the session on all devices immediately; upgrading is rate-limited like account creation; asking for the verification email too often is refused with a message; with no server configured the welcome screen still appears and the account choices say accounts aren't available.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The game works fully with no connection and no account (Priority: P1)

A player launches the game with no connection, or the game's server is unreachable, or they simply never choose an account. Everything works exactly as before this feature: stages, runs, inventory, upgrades, saving and resuming. Nothing waits on the network, and no error blocks play. The account screen tells them their progress is stored only on this device and is not saved to the cloud.

**Why this priority**: Offline playability is non-negotiable (constitution II, risk §18). A network feature that can break the game is worse than none.

**Independent Test**: Launch with the network disabled from a fresh install; play a full run, save, reload and resume; confirm no blocking errors and the account screen shows the "not saved to the cloud" notice.

**Acceptance Scenarios**:

1. **Given** no connection on first launch, **When** the player chooses "Play without account" on the welcome screen, **Then** the lobby opens and every game feature works.
2. **Given** a device with no account, **When** the player opens the account screen, **Then** it states that progress is stored only on this device and is not saved to the cloud, and offers "Continue as guest", sign in and create account.
3. **Given** the server is down or slow while the player has an account, **When** the player plays, **Then** gameplay and local saving are unaffected and any account action shows a clear "try again later" message instead of hanging.
4. **Given** an existing player who updates from a version without accounts, **When** the game launches, **Then** their local progress is untouched, they start with no account, and they see the welcome screen once.
5. **Given** a version of the game built without a server configured, **When** the game launches for the first time, **Then** the welcome screen still appears; "Continue as guest", sign in and create account say "Accounts aren't available in this version." and leave the screen open; "Play without account" works and the whole game is playable.

---

### User Story 2 - A player continues as a guest (Priority: P1)

On first launch the game shows a welcome screen with four choices: "Continue as guest", sign in, create account, and "Play without account". A player who doesn't want to enter an email selects "Continue as guest" (there, or later on the account screen). The game creates a guest account for them and remembers it on the device. On every later launch the game recognizes the same guest and doesn't offer the guest choice again.

**Why this priority**: The guest is the low-friction path to an identity, which upgrading (Story 3) and later cloud sync (feature 007) build on.

**Independent Test**: From a fresh install online, confirm the welcome screen appears, select "Continue as guest"; confirm the account screen shows a guest identity; relaunch and confirm no welcome screen appears and the same guest identity is shown.

**Acceptance Scenarios**:

1. **Given** a first launch, **When** the game starts, **Then** the welcome screen is shown before the lobby with "Continue as guest", sign in, create account and "Play without account".
2. **Given** the welcome screen, **When** the player chooses "Play without account", **Then** the lobby opens with no account and the welcome screen is never shown again on this device.
3. **Given** a device with no account and a working connection, **When** the player selects "Continue as guest" (on the welcome screen or the account screen), **Then** a guest account is created and remembered on the device, and the welcome screen is never shown again.
4. **Given** a device that remembers a guest identity, **When** the game launches again, **Then** the same guest identity is used, no new guest account is created, and the player is not offered the guest choice again.
5. **Given** a device with no account and no connection, **When** the player selects "Continue as guest", **Then** they are told an internet connection is required, and they can still choose "Play without account" (on the welcome screen) or keep playing (from the account screen).
6. **Given** the player taps "Continue as guest" twice quickly, **When** creation completes, **Then** exactly one guest account exists for the device.
7. **Given** the welcome screen was dismissed, **When** the player signs out or deletes their account later, **Then** the welcome screen does not come back; the account screen offers the choices instead.
8. **Given** a guest account is being created, **When** the player is waiting, **Then** gameplay is not blocked.

---

### User Story 3 - A guest upgrades to an email/password account (Priority: P2)

A guest player wants to secure their account. On the account screen they enter an email and a password. Their guest account becomes an email/password account with the same identity, and the game sends a verification email to the address.

**Why this priority**: Guest identities live only on one device; upgrading is how a player makes their identity recoverable and, after feature 007, usable on another device.

**Independent Test**: As a guest, note the account identity, upgrade with a new email and password, confirm the account screen shows the email and the same identity and that a verification email arrives; sign out and sign back in with those credentials and confirm the same identity returns.

**Acceptance Scenarios**:

1. **Given** a guest player online, **When** they upgrade with a valid, unused email and a valid password, **Then** the account keeps the same identity, is now an email/password account, and a verification email is sent.
2. **Given** a guest player, **When** they try to upgrade with an email already used by another account, **Then** the upgrade is refused with a clear message and offered the option to sign in to that account instead; the guest account is unchanged.
3. **Given** a guest player, **When** they enter an invalid email or a password that doesn't meet the rules, **Then** they see what is wrong before anything is sent and the guest account is unchanged.
4. **Given** a guest player with no connection, **When** they open the upgrade form, **Then** they are told an internet connection is required, and nothing is lost.

---

### User Story 4 - A player signs in to an existing email/password account (Priority: P2)

A player who already has an email/password account (for example, made on another device) signs in on this device. The device now uses that account and keeps it across launches until the player signs out.

**Why this priority**: Without sign-in, an upgraded account could never be reached again from another device or after reinstalling, which is the point of upgrading.

**Independent Test**: Create an account on one device (or browser profile), then on a second one sign in with those credentials and confirm the account screen shows the same account; relaunch and confirm it is still signed in.

**Acceptance Scenarios**:

1. **Given** valid credentials, **When** the player signs in, **Then** the device uses that account and keeps it across launches.
2. **Given** a wrong email or password, **When** the player signs in, **Then** they see a single generic "email or password is incorrect" message that does not reveal which part was wrong or whether the email exists.
3. **Given** the device currently has a guest that was never upgraded, **When** the player starts signing in to another account (from any path, including "sign in instead" after an email-taken error), **Then** they are warned that the current guest account will no longer be reachable from this device, and can cancel or choose "Add email first" to upgrade the guest instead. If they continue and sign-in succeeds, the abandoned guest account is deleted on the server.
4. **Given** the player signs in, **When** sign-in completes, **Then** the local save on this device is not changed (what happens to progress between devices is feature 007).
5. **Given** repeated failed sign-in attempts for the same account or from the same device, **When** a limit is exceeded, **Then** further attempts are temporarily refused with a clear message.

---

### User Story 5 - A player creates a new email/password account directly (Priority: P2)

A player with no account creates a brand-new email/password account from the account screen. A verification email is sent to the address.

**Why this priority**: The direct path for players who want a real account from the start.

**Independent Test**: With no account, register with a new email and password, confirm the account screen shows the email and a verification email arrives; relaunch and confirm still signed in.

**Acceptance Scenarios**:

1. **Given** a player with no account online, **When** they register with a valid, unused email and a valid password, **Then** a new account is created, the device uses it, and a verification email is sent.
2. **Given** an email already in use, **When** they try to register with it, **Then** registration is refused with a clear message and the option to sign in instead.

---

### User Story 6 - A player verifies their email (Priority: P3)

After registering or upgrading, the player opens the verification email and follows its link. The account is marked as verified, and the account screen shows it. Until then, the account screen shows the email as unverified and offers to resend the email.

**Why this priority**: Confirms the player owns the address before it is relied on for password recovery; the account works without it.

**Independent Test**: Register, confirm the account screen shows "unverified" and a resend option; follow the link in the email; confirm the account screen shows "verified".

**Acceptance Scenarios**:

1. **Given** an unverified account, **When** the player follows a valid verification link, **Then** the account is marked verified and they see a confirmation.
2. **Given** an unverified account, **When** the player asks to resend the verification email, **Then** a new email is sent and earlier links stop working.
3. **Given** an expired, already used or invalid link, **When** the player follows it, **Then** they see a clear message and can request a new email from the account screen.
4. **Given** an unverified account, **When** the player plays or signs in, **Then** everything works; verification is not required to use the account.
5. **Given** an unverified account with the game open (on this or another device), **When** the player follows a valid verification link, **Then** the account screen shows "Verified" within a few seconds without a reload, both when the screen stayed open in front and when the player returns to the game (FR-015a).

---

### User Story 7 - A player resets a forgotten password (Priority: P2)

A player who forgot their password selects "Forgot password" on the sign-in form and enters their email. They receive an email with a link where they set a new password, then sign in with it.

**Why this priority**: Without it, a forgotten password means the account is lost for good.

**Independent Test**: Request a reset for a registered email, follow the link, set a new password, and confirm sign-in works with the new password and fails with the old one.

**Acceptance Scenarios**:

1. **Given** a registered email, **When** the player requests a reset, **Then** a reset email is sent to it.
2. **Given** any email (registered or not), **When** the player requests a reset, **Then** they see the same "if an account exists, we sent an email" message, so the request does not reveal whether the email has an account.
3. **Given** a valid reset link, **When** the player sets a new password that meets the rules, **Then** the password is changed, the link stops working, and every existing session of the account is signed out.
4. **Given** an expired, already used or invalid link, **When** the player opens it, **Then** they see a clear message and can request a new reset email.
5. **Given** a player completes a reset through the link, **When** the reset succeeds, **Then** the account is also marked verified (they proved they own the email).

---

### User Story 8 - A player signs out (Priority: P3)

A player signed in with an email/password account signs out from the account screen. The device forgets that account and returns to having no account. Local progress stays on the device. Guests can't sign out: a guest has no password, so signing out would lose the guest account for good. A guest leaves only by upgrading, deleting the account, or signing in to another account after a warning.

**Why this priority**: Needed for shared devices and switching accounts; less frequent than the other flows.

**Independent Test**: While signed in with an email account, sign out; confirm the account screen shows the no-account state, local progress is intact, and signing back in restores the account.

**Acceptance Scenarios**:

1. **Given** a signed-in email/password account, **When** the player signs out, **Then** the device has no account, the local save is unchanged, and no guest is created.
2. **Given** a guest, **When** the player opens the account screen, **Then** no sign-out action is offered; the guest's actions are add email, sign in to another account, and delete account.

---

### User Story 9 - A player deletes their account (Priority: P3)

A player decides to delete their account from the account screen. After a clear confirmation step, the account and all data the server holds about it are permanently deleted, and the device returns to having no account. Local progress stays on the device.

**Why this priority**: Required by the app stores for apps that let players create accounts (M17), and the player's right to remove their data.

**Independent Test**: Delete an email/password account after confirming; confirm the device shows the no-account state, local progress is intact, and signing in with the old credentials fails; register again with the same email and confirm it works as a new account.

**Acceptance Scenarios**:

1. **Given** a signed-in email/password account, **When** the player confirms deletion and re-enters their password, **Then** the account and all its server-side data are permanently deleted and the device has no account.
2. **Given** a guest account, **When** the player confirms deletion, **Then** the guest account is permanently deleted and the device has no account (no password is asked for).
3. **Given** the player opens the deletion confirmation, **When** they cancel, **Then** nothing changes.
4. **Given** an account was deleted, **When** anyone signs in with its old credentials, **Then** sign-in fails with the normal generic message, and the email can be used to register again.
5. **Given** an account is deleted, **When** deletion completes, **Then** the local save on the device is unchanged.
6. **Given** a wrong password at the confirmation step, **When** the player confirms, **Then** nothing is deleted and they see an error.

---

### Edge Cases

- The device loses its connection in the middle of guest creation, upgrade, sign-in, registration, password reset or deletion: the action fails cleanly, nothing is half-done on the device (at most one remembered identity, no half-upgraded or half-deleted account), and the player can retry. A guest-creation response lost in transit can leave an unused guest account on the server; it holds no data and is never reachable.
- Two copies of the game run at once on one device (e.g., two tabs of the web build) and both create a guest: at most one guest identity ends up remembered on the device.
- The remembered session is no longer valid (signed out by a password reset, the account was deleted from another device, the session expired, or it was revoked): the game keeps working, does not crash or loop, forgets the session, and shows the no-account state (see FR-019). An expired email session tells the player to sign in again.
- A player stays offline past their session's expiry: the game plays normally; the next time the game is online the expired session is detected and the player is signed out (FR-018).
- A session credential is copied and used from another device after the real device has already replaced it: the server treats this as theft and ends that session everywhere (FR-031). Two copies of the game on one device refreshing at the same moment must not trigger this.
- The player clears the app/browser data: the remembered session is gone along with the local save; a never-upgraded guest is unrecoverable (as the account screen warned).
- An email entered with different letter case or surrounding spaces (e.g. " Player@Mail.com") is treated as the same email.
- The email service fails when sending: registration or upgrade still succeeds and the player can resend the verification email later; a reset request still shows the same neutral message.
- A verification or reset link is opened on a different device than the one where the player plays: it still works.
- The server returns an unexpected error or response: the player sees a generic "something went wrong, try again" message, never raw error details.
- A save file from before this feature loads without any change or loss; account information is not required to load or play.
- The first launch after updating happens while an interrupted run is saved: the welcome screen appears first, and the resume offer follows once it is dismissed.
- The welcome screen is closed by a reload before the player chooses: it is shown again on the next launch.
- A run is in progress when an account action completes in the background: the run is not interrupted.

## Requirements *(mandatory)*

### Functional Requirements

**Server and identities**

- **FR-001**: The project MUST include an online game server that issues and verifies player identities, reachable by the game over the internet in production.
- **FR-002**: The system MUST support two kinds of accounts: guest accounts (no email or password) and email/password accounts. Every account has a stable, unique identity that never changes, including when a guest is upgraded.
- **FR-003**: The server MUST store passwords only in a form that cannot be reversed to the original password, and MUST never return a password or its stored form to the game.
- **FR-004**: The server MUST limit repeated failed sign-in attempts, account-creation requests (guest and email), guest upgrades, and verification/reset email requests, to slow down guessing and abuse, and tell the game when a request was refused for this reason.

**Guest accounts**

- **FR-005**: A guest account MUST be created only when the player selects "Continue as guest"; the game MUST never create one automatically.
- **FR-005a**: On the first launch on a device (including the first launch after updating from a version without accounts), the game MUST show a welcome screen before the lobby offering "Continue as guest", sign in, create account, and "Play without account". The welcome screen is dismissed for good once the player chooses "Play without account" or ends up with an account through any of the other choices; a choice that fails (for example, no connection) leaves it open. After that, these choices are offered only on the account screen.
- **FR-005b**: When the game is built without a server configured, the welcome screen MUST still appear on first launch. "Continue as guest", sign in and create account MUST show "Accounts aren't available in this version." without leaving the welcome screen, and "Play without account" MUST work as usual. The account screen MUST show the no-account notice plus the same text.
- **FR-006**: Once a guest is remembered on the device, the game MUST NOT offer "Continue as guest" again until the device has no account; then it is offered on the account screen only.
- **FR-007**: A device MUST never end up with more than one remembered identity; repeated taps or an interrupted guest creation MUST NOT create duplicate guests or leave a broken identity.
- **FR-008**: Selecting "Continue as guest" with no connection MUST show that a connection is required and leave the player able to play with no account.

**Email/password accounts**

- **FR-009**: A guest MUST be able to upgrade to an email/password account; the upgrade keeps the same identity.
- **FR-010**: A player with no account MUST be able to register a new email/password account.
- **FR-011**: A player MUST be able to sign in to an existing email/password account with their email and password.
- **FR-012**: Emails MUST be unique across accounts, compared case-insensitively and ignoring leading/trailing spaces. Registering or upgrading with an email already in use MUST be refused with a message that offers sign-in instead.
- **FR-013**: Passwords MUST be at least 8 characters long. The game MUST check email format and password length before sending and show what is wrong.
- **FR-014**: Failed sign-in MUST show one generic message that does not reveal whether the email exists or which field was wrong.

**Email verification and password reset**

- **FR-015**: After registration or upgrade, the server MUST email a verification link to the address. Following a valid link marks the account verified. Links expire after 24 hours, work once, and a newly requested link invalidates earlier ones. The account screen MUST show whether the email is verified and let an unverified player resend the email. An unverified account MUST otherwise work normally.
- **FR-015a**: The game MUST show a completed verification without a reload (user decision 2026-10-14, Phase D testing). While the account screen is open, the game is visible and online, a server is configured, and the email is unverified, the game MUST re-check the account about every 3 seconds, and say "Waiting for verification…" next to the unverified status while it does. It stops when the account is verified, the screen closes, the game is hidden or goes offline, and after 10 minutes on the screen; it resumes when the game is visible and online again within those 10 minutes. Separately, whenever the game becomes visible again or regains focus while the email is unverified, it MUST re-check at once. These checks run in the background (FR-027) and never show an error.
- **FR-016**: A player MUST be able to request a password reset by email from the sign-in form. The response MUST be the same whether or not the email has an account. Reset links expire after 1 hour and work once. Setting a new password through the link MUST meet the password rules, immediately sign out every existing session of the account on every device, and mark the email verified.
- **FR-017**: Verification and reset links MUST work when opened on any device with a web browser, independently of where the player plays.

**Remembering the identity, sign-out, deletion**

- **FR-018**: The device MUST remember the current account across app restarts and reloads until the player signs out, deletes the account, or the session ends. Email/password sessions MUST end 14 days after the session was last used, or 90 days after the player signed in (or upgraded), whichever comes first; using the game online (any server request) counts as use. The player then signs in again, and the account screen says the session expired. Guest sessions MUST NOT expire on a schedule.
- **FR-019**: If the server reports that the remembered session is no longer valid (expired, revoked, or ended for theft), the game MUST forget it and return to the no-account state, without affecting play or the local save.
- **FR-020**: A player with an email/password account MUST be able to sign out, online or offline. The device signs out at once; the server ends the session immediately when online, or as soon as the device is next online. Signing out MUST NOT change or delete the local save, and the device MUST return to the no-account state without creating a guest. Guests MUST NOT be offered sign-out.
- **FR-021**: A player MUST be able to permanently delete their account (guest or email/password) from the account screen after an explicit confirmation; email/password accounts MUST also re-enter their password. Deletion removes the account and all server-side data about it, immediately signs out all its sessions on every device, frees the email for re-registration, leaves the local save unchanged, and returns the device to the no-account state.
- **FR-022**: Before signing in to another account makes a never-upgraded guest unreachable from this device, the game MUST warn the player that the guest cannot be recovered, and let them cancel or choose "Add email first" (which opens the upgrade form). When the player continues and sign-in succeeds, the game MUST delete the abandoned guest account on the server (best effort; if it can't, it MUST at least end the guest's session, now or when next online).

**Account screen and messaging**

- **FR-023**: The game MUST provide an account screen, reachable from the lobby, that shows the current state: no account, guest, or email/password account (showing the email and whether it is verified), and offers the actions valid for that state (continue as guest, sign in, register, forgot password, upgrade, resend verification, sign out, delete account).
- **FR-024**: For a device with no account, the account screen MUST state that progress is stored only on this device and is not saved to the cloud. For a guest, it MUST state that the account is tied to this device and encourage upgrading. Until cloud sync (feature 007) ships, no screen may claim that progress is backed up to the cloud.
- **FR-025**: All account actions MUST show progress while waiting and a clear message on failure, including a specific message when there is no connection and when the server is unreachable. No raw technical error text is shown to the player.
- **FR-026**: Account screens and prompts (including the welcome screen) MUST appear only outside a run, never during a run. The welcome screen MUST NOT discard an interrupted run waiting to be resumed: the resume offer is still shown after the welcome screen is dismissed.

**Offline safety and save integrity**

- **FR-027**: No game feature (starting the game, the lobby, runs, saving, loading, resuming) may wait for, depend on, or fail because of the server, the email service or the connection. Account work runs in the background.
- **FR-028**: The local save format MUST stay backward compatible: existing saves load without loss, and any account-related data added to local storage MUST have safe defaults when missing.
- **FR-029**: This feature MUST NOT upload or download any save data; save sync is feature 007.
- **FR-030**: The definitions of the save data MUST be shareable by the game and the server, so feature 007 can use a single definition on both sides.

**Session security**

- **FR-031**: The credential that keeps a device signed in MUST be replaced regularly while the player uses the game. If a replaced credential is used again after its replacement has itself been used, the server MUST treat it as stolen and end that session on every device. A replacement that never reached the device (for example a response lost on a bad network) MUST NOT end the session, and neither may two copies of the game on the same device refreshing at the same time.
- **FR-032**: The credentials MUST be kept on the device behind one storage interface, so a later feature (M17) can move them into the phone's secure storage without changing the rest of the game.

### Key Entities *(include if feature involves data)*

- **Account**: a player identity on the server. Has a stable unique identity, a kind (guest or email/password), an email (email accounts only, unique), a protected password (email accounts only), whether the email is verified, and when it was created and upgraded. A guest becomes an email account by upgrade without changing identity. Deleting it removes everything below too.
- **Session**: a signed-in device for an account. The device holds a long-lived credential that is replaced on use, and a short-lived pass derived from it for each request. It ends on sign-out (email accounts), password reset, account deletion, expiry (email accounts: 14 days idle / 90 days total), or detected theft. Never contains the password.
- **Email token**: a single-use, expiring link token for email verification or password reset, tied to one account.
- **Welcome screen seen**: a per-device flag recording that the welcome screen was dismissed; stored with the account data, not the save file.
- **Device account state**: what the device currently is from the account point of view: no account, guest, or email/password account. Drives the account screen.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: With the network disabled, a player can complete a fresh install → "Play without account" → full run → reload → resume flow with zero blocking errors, and the time to reach the home screen is no more than 1 second slower than before this feature.
- **SC-002**: "Continue as guest" online leaves the device with a remembered guest within 5 seconds; across 20 relaunches the same guest is used and no extra guest account is created.
- **SC-003**: A guest can upgrade to an email/password account in under 1 minute, and after upgrading, signing in on a second device shows the same account identity.
- **SC-004**: Verification and reset emails arrive within 2 minutes of the request in normal conditions.
- **SC-005**: A player who forgot their password can regain access through the reset flow in under 3 minutes.
- **SC-006**: After the server is made unreachable mid-session, every account action reports failure within 15 seconds and gameplay is not interrupted.
- **SC-007**: 100% of save files created before this feature load unchanged after it ships.
- **SC-008**: Responses to sign-in failures and to reset requests are identical for registered and unregistered emails in 100% of cases.
- **SC-009**: After an account is deleted, its old credentials never sign in again, and no data about it remains on the server.
- **SC-010**: The welcome screen is shown on exactly one launch per device in 100% of cases where the player makes a successful choice on it (a failed choice leaves it open).
- **SC-011**: After sign-out, the signed-out device's credentials are refused on their next server request; after a password reset or account deletion, the credentials of **every** device of that account are refused on their next server request (0 requests accepted after the change in both cases). Sign-out does not affect the account's other devices.
- **SC-012**: An email session unused for 14 days, or 90 days after sign-in, is refused on its next request in 100% of cases; a guest session used once a year still works.

## Assumptions

- **Hosting and stack (from the user)**: the server lives in this repository in its own directory, is built with NestJS, and runs on Railway (basic plan) with a Postgres database. Email is sent through Resend. The game talks to the server through a client layer in `src/api/` and a `useAuth` composable; the session is remembered with Capacitor Preferences (with the existing web fallback). These are recorded here for the plan; the requirements above stay technology-neutral.
- Magic link, Google and Apple sign-in are out of scope and come in a later feature. Cloud save sync, the overwrite warning, the first-login "keep local or cloud" choice, and server-side anti-cheat checks are feature 007.
- Changing the email address or the password of a signed-in account (other than through the reset flow) is out of scope.
- The verification and reset links open a small web page served by the project (the deployed web build or the server), so they work without the game installed.
- The user sets up the external accounts (Railway, Resend, a sending domain or Resend's test sender) and provides their keys; agents do not create accounts or handle real credentials.
- Email/password sessions expire as in FR-018; guest sessions don't expire on a schedule. A guest whose session is lost (app data cleared, theft detection) is unrecoverable, since it has no credentials. Guests can't sign out, which removes the most common way to lose one.
- "Immediately" for revocation means on the next server request from any device, assuming the single server instance planned for this feature. A server restart makes every device refresh its short-lived pass once, which re-checks the session.
- The account screen is a lobby view reached from the existing bottom navigation or the home screen header; the exact placement is a plan decision.
- The remembered session is account data, not game progress, so it is kept separately from the save file and does not change `SaveFileV1` in this feature (the save stays playable without it).
- The client and server code stay separated: the game does not import server code and the server does not import Vue or Phaser code; only shared pure type/data definitions are shared (constitution I).
- The server address is configured per environment (local development, production); local development can run the server on the developer's machine.
- Expected load is small (a hobby game); no scaling targets beyond a single server instance are required.
