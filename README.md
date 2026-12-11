# KumiDiagrams

KumiDiagrams is a desktop application for creating and organizing Mermaid diagrams. It combines SvelteKit, Tauri, and a local Rust backend, so diagram editing feels like a native app while your diagrams remain plain text files inside project folders.

<img width="1264" height="804" alt="CleanShot 2026-07-05 at 13 23 22" src="https://github.com/user-attachments/assets/a7d7bdc6-81bf-47cd-8811-c719761e6c52" />
<img width="1264" height="806" alt="CleanShot 2026-07-05 at 13 23 09" src="https://github.com/user-attachments/assets/5a7f43cd-5e32-4033-8ac0-93b5346e4800" />


## Features

- **Projects as folders** - each project is a separate directory with `.mmd` diagrams and optional `.kumi-diagrams.json` configuration.
- **File tree management** - create, rename, and delete folders and diagrams directly from the app.
- **Mermaid editor** - the preview renders automatically while you type, and syntax errors are shown immediately.
- **Editor autocomplete** - the app detects the diagram type and suggests Mermaid identifiers, keywords, and directions. Currently supported for flowcharts, sequence diagrams, state diagrams, and ER diagrams.
- **Appearance configuration** - global, project-level, and per-diagram settings for theme, font, background, Mermaid look, and connection curves.
- **PNG export** - save a diagram as a PNG file or copy the rendered image to the clipboard.
- **Optional AI** - Generate initial Mermaid source with local Ollama or an OpenAI-compatible endpoint.

## Icons

For icons, we use [GLINCKER/thesvg](https://github.com/GLINCKER/thesvg). Reference an icon with the `icons:` prefix (the `logos:` alias also works):

Only icons referenced by a diagram are loaded from the theSVG jsDelivr CDN.

## Requirements

To run the project from source, you need:

- macOS 15 or newer for the target application bundle,
- Node.js,
- pnpm,
- Rust and Cargo,
- system dependencies required by Tauri 2,
- optionally Ollama if you want to generate diagrams with a local model.

## Install From DMG

1. Download `KumiDiagrams.dmg` from the project release.
2. Open the `.dmg` file.
3. Move `KumiDiagrams.app` to the `Applications` folder.
4. If macOS blocks the app clear quarantine attributes:

   ```bash
   xattr -c /Applications/KumiDiagrams.app/
   ```

5. Launch the app from Launchpad or from the `Applications` folder.

## Manual Installation

1. Clone the repository:

   ```bash
   git clone <repository-url>
   cd kumi-diagrams
   ```

2. Install frontend dependencies:

   ```bash
   pnpm install
   ```

3. Run the app in development mode:

   ```bash
   pnpm tauri dev
   ```

4. Build the production bundle:

   ```bash
   pnpm tauri build
   ```

   Tauri artifacts will be available in:

   ```text
   src-tauri/target/release/bundle/
   ```

## Useful Commands

```bash
pnpm dev          # frontend only, Vite/SvelteKit
pnpm check        # TypeScript and Svelte checks
pnpm test:unit    # unit tests
pnpm build        # frontend build
pnpm tauri dev    # desktop app in development mode
pnpm tauri build  # desktop app and installers
```

## AI Configuration

Select a provider in **Settings**, enable AI generation, and save your settings.

- **Ollama** connects to the local server at `localhost:11434`. Pull a model in Ollama and select it from the list.
- **OpenAI-compatible** uses the API base URL (such as `https://api.openai.com/v1`), a model ID, and an API key if the endpoint requires one. The key is stored in the local settings file at `~/.kumi-diagrams/config.json`.

Enter a description when creating a diagram to generate its initial Mermaid source. A remote endpoint receives the description and the generation instructions.

Open **Chat** in an existing diagram to ask questions or request changes. Each message includes the current Mermaid source. Use **Apply to diagram** to update the file with a proposed change.

## Project Data

KumiDiagrams stores diagrams as `.mmd` files. Project appearance configuration is stored in `.kumi-diagrams.json` inside the project directory. This makes diagrams easy to keep in Git, edit manually, and move between machines without being locked into the app.
