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

## Install on Windows

lekhak.studio currently runs on 64-bit Windows. The repository includes these **CP-028 preview installers**:

- [Windows setup (`.exe`, NSIS)](installers/windows/lekhak.studio_0.1.0_cp028-recovery_x64-setup.exe)
- [Windows installer (`.msi`)](installers/windows/lekhak.studio_0.1.0_cp028-recovery_x64_en-US.msi)
- [SHA-256 checksums](installers/windows/SHA256SUMS.txt)

These are unsigned preview packages. They were generated successfully, but have **not** been independently installed in a clean Windows environment. Windows may show a publisher or SmartScreen warning. Check the downloaded file's SHA-256 against the checksum file before opening it; do not install it if the checksum differs. Use only one installer, not both.

1. Download the `.exe` or `.msi` file above and the checksum file.
2. In PowerShell, run `Get-FileHash .\lekhak.studio_0.1.0_cp028-recovery_x64-setup.exe -Algorithm SHA256` (use the MSI filename instead if you downloaded the MSI) and compare the result with `SHA256SUMS.txt`.
3. Open the installer. If Windows asks to allow the installation to make changes, choose **Yes** only after checking the checksum.
4. Follow the setup prompts, then open **lekhak.studio** from the Windows Start menu.

These preview packages are for evaluation and personal use. See the [verification status](#verification-status) before relying on them for important work.

## Run locally on Windows

This option is for developers. Install Node.js, pnpm, Rust with the MSVC toolchain, and the [Windows prerequisites for Tauri 2](https://v2.tauri.app/start/prerequisites/). From the project folder, run:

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

Windows installers are generated under `src-tauri/target/release/bundle/`. The CP-028 preview packages linked above are copied into `installers/windows/`; other generated installers, build output, smoke exports, local app databases, and internal QA records remain excluded from Git.

## License

This project is licensed under the [MIT License](LICENSE). The license permits personal and commercial use, modification, and redistribution, subject to its notice and warranty terms. Third-party packages and assets may have their own terms; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for the current initial inventory, which is not a complete audit.

## Verification status

This is a personal-use build, not a private-beta release. Automated and packaged checks are recorded locally. Physical offline use, clean-environment installer lifecycle, and some manual visual checks remain unverified. The Android companion and account sync have not been built.
