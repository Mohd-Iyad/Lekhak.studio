# lekhak.studio

**A focused writing studio for novels and journals**, built by iyadlabs.

Plan and write manuscripts by part, chapter, and scene. Keep dated Journal entries, track writing goals, manage story notes and characters, create backups, and export book-ready DOCX, PDF, and EPUB files.

## Features

- Distraction-free rich-text writing with autosave and recovery drafts
- Manuscript organization, notes, world-building, and version history
- A separate Journal for personal entries
- Writing goals, daily statistics, and sprint tracking
- Local formatting preview and DOCX, PDF, and EPUB export
- Local backup and restore
- Light and dark themes with bundled fonts

## Data and privacy

The current Windows application stores manuscripts, Journal entries, and settings locally in SQLite at `%APPDATA%\com.lekhakstudio.app`. Exported documents are copies written to a location chosen by the writer. The current Windows release has no account or cloud-sync service and keeps document generation local.

Use **Settings → Back Up Now** to create a separate backup. Keep a copy outside the application data folder for protection against device loss.

An Android companion with one owner account and optional cross-device sync is planned. It is not implemented or available yet; no writing is uploaded by the current release.

## Run locally on Windows

Install Node.js, pnpm, Rust with the MSVC toolchain, and the Windows prerequisites for Tauri 2. Then run:

```powershell
pnpm install
pnpm tauri dev
```

## Checks and builds

```powershell
pnpm test
pnpm build
pnpm exec tauri build
```

Windows installers are generated under `src-tauri/target/release/bundle/`. Generated installers, build output, smoke exports, local app databases, and internal QA records are excluded from Git.

## License

No license has been selected for the application source. GitHub hosting alone does not grant permission to reuse it. See [LICENSE_STATUS.md](LICENSE_STATUS.md) and the initial [third-party license inventory](THIRD_PARTY_NOTICES.md).

## Verification status

This is a personal-use build, not a private-beta release. Automated and packaged checks are recorded locally. Physical offline use, clean-environment installer lifecycle, and some manual visual checks remain unverified. The Android companion and account sync have not been built.
