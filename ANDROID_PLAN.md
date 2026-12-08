# Android companion plan

**Status:** architecture decision recorded; planning only. No Android project, account system, or cloud sync is implemented.

## Product direction

Model selected from the owner's request for one account across Windows and Android: one iyadlabs owner account, separate local SQLite working copies, and optional sync when online. Writing, journaling, autosave, and reading existing work continue offline. The current Windows release remains local-only until a sync service is selected and implemented.

An account means the same identity can sign in on both devices. It does not mean data should only exist on a server or that editing requires an internet connection.

## Proposed shape

- Reuse the existing React/Tauri application where the desktop layout adapts cleanly; design a narrow, touch-first writing layout rather than shrinking the three-column desktop screen.
- Keep SQLite as each device's working copy. Existing manuscript and Journal operations should remain local and usable without sign-in or connectivity unless the owner chooses otherwise.
- Add an authenticated sync service only after selecting the service, account recovery method, and data retention policy.
- Queue local changes while offline and sync after reconnect. Store stable record IDs, per-record revisions, tombstones for deletes, and sync cursors. Do not silently use last-write-wins for simultaneous edits to a chapter or Journal entry; preserve both revisions and present a simple conflict resolution flow.
- Protect credentials in platform storage, use encrypted transport, enforce per-account server access rules, and provide explicit export and account/data deletion paths. Decide whether server-side encryption is sufficient or end-to-end encryption is required before selecting a backend.
- Preserve the existing desktop database during any migration. Test backup and restore before enabling account sync for existing manuscripts.

## Existing technical fit

- The project already uses Tauri 2, React, TypeScript, SQLite, UUID identifiers, and local migrations.
- Tauri documents Android support; its SQL plugin lists Android as a supported platform. References: [Tauri Android prerequisites](https://v2.tauri.app/start/prerequisites/) and [Tauri SQL plugin](https://v2.tauri.app/plugin/sql/).
- This checkout has no generated Android project under `src-tauri/gen/android`. Android Studio, Android SDK/NDK environment variables, `adb`, and Gradle were not found in the current build environment; only a Java executable was found. Android builds therefore cannot be verified here yet.
- The current app has no account or sync implementation. Tauri mobile permission behavior, native file dialogs/backup, keyboard behavior, and touch layout need a platform audit before shipping.
- The current shell is desktop-shaped: `AppShell` uses a 208 px or 56 px left navigation rail, `TitleBar` has desktop window controls, and `WritingWorkspace` reserves 224 px and 268 px for its outline and context panels. On phones, replace those with a compact top bar/bottom navigation and one-at-a-time outline/context sheets so the writing surface remains wide enough.
- `JournalView` already has a small-screen width rule for its entry list, but date/search controls, editor height with the soft keyboard open, and touch-target sizes have not been reviewed on a phone.
- The production CSP currently allows only Tauri IPC connections. Keep that default for the current Windows release; a future account build must add only the selected auth/sync host and document the exact endpoint policy.

## Backend recommendation (not yet selected)

**Recommended starting point: Supabase Auth plus Postgres, with the existing SQLite databases kept as device-local working copies and a custom sync queue.** This fits the current relational records and permits explicit revision/conflict handling. Use per-user Row Level Security for every synchronized row and never ship a service-role key in either client. Supabase documents email/password authentication and `auth.uid()`-based row policies ([Auth](https://supabase.com/docs/guides/auth), [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)).

Firebase is an alternative if managed document synchronization is preferred. Firestore documents offline persistence across Android and web, but concurrent writes to the same document resolve with last-write-wins; that behavior would need to be replaced or wrapped in revision/conflict handling for manuscript text ([Firestore offline access](https://firebase.google.com/docs/firestore/manage-data/enable-offline)).

This is a recommendation only. No service project has been created, no provider credentials exist in the repo, and no manuscript data has been uploaded. The owner still needs to choose server-readable storage versus end-to-end encryption; end-to-end encryption affects account recovery and key-loss behavior.

## Decisions required before implementation

1. Choose or authorize a backend and sign-in method. No provider is selected in this draft.
2. Decide whether the service may store readable manuscript text or must use end-to-end encryption.
3. Choose whether Android is a private APK for personal use first or a Google Play release target.

## Acceptance checks for a first Android build

- Install and launch on an Android emulator and a physical device; create, edit, autosave, close, and reopen a manuscript and Journal entry.
- Verify local persistence with network disabled. Verify queued changes sync after reconnect and appear under the same account on Windows.
- Test edits on both devices while offline, conflict recovery, deletion/restore, backup, account sign-out, and reinstall behavior without losing local unsynced work.
- Check touch targets, one-column navigation, soft keyboard/selection behavior, focus mode, text scaling, dark/light theme, and low-storage/error states.
- Keep Android checks separate from the existing Windows QA claims. No Android behavior is currently verified.
