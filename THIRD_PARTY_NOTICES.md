# Third-party license inventory

This initial inventory was read from the installed package metadata for direct dependencies declared in `package.json`. It is not a complete transitive dependency or Rust crate inventory.

## Runtime JavaScript dependencies

| Packages | Declared license metadata |
|---|---|
| `@fontsource/inter`, `@fontsource/lora`, `@fontsource/merriweather`, `@fontsource/noto-sans-devanagari` | OFL-1.1 |
| `@tauri-apps/api`, `@tauri-apps/plugin-dialog`, `@tauri-apps/plugin-fs`, `@tauri-apps/plugin-sql` | Apache-2.0 OR MIT |
| `@tiptap/extension-character-count`, `@tiptap/extension-placeholder`, `@tiptap/extension-text-align`, `@tiptap/extension-underline`, `@tiptap/pm`, `@tiptap/react`, `@tiptap/starter-kit` | MIT |
| `docx`, `pdfmake`, `react`, `react-dom`, `react-router-dom`, `zustand` | MIT |
| `jszip` | MIT OR GPL-3.0-or-later |
| `lucide-react` | ISC |

## Development JavaScript dependencies

| Packages | Declared license metadata |
|---|---|
| `@tailwindcss/vite`, `@tiptap/core`, `@types/node`, `@types/react`, `@types/react-dom`, `@vitejs/plugin-react`, `tailwindcss`, `vite`, `vitest` | MIT |
| `@tauri-apps/cli` | Apache-2.0 OR MIT |
| `pdfjs-dist`, `typescript` | Apache-2.0 |

The Noto Sans Devanagari font notice is retained at `src/assets/fonts/NotoSansDevanagari-OFL.txt`. Font packages provide their license files through the package manager. Before a public release, review the full resolved dependency tree, Rust crates, package notices, and the application's original logo/artwork.
