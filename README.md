# KumiDiagrams

KumiDiagrams is a desktop application for creating and organizing Mermaid diagrams, LikeC4 models, Excalidraw drawings and Markdown documents. It combines SvelteKit, Tauri, and a local Rust backend, so diagram editing feels like a native app while your diagrams remain plain text files inside project folders.

<img width="1264" height="804" alt="CleanShot 2026-07-05 at 13 23 22" src="https://github.com/user-attachments/assets/a7d7bdc6-81bf-47cd-8811-c719761e6c52" />
<img width="1264" height="806" alt="CleanShot 2026-07-05 at 13 23 09" src="https://github.com/user-attachments/assets/5a7f43cd-5e32-4033-8ac0-93b5346e4800" />


## Features

- **Projects as folders** - each project is a separate directory with `.mmd`, `.excalidraw`, `.md` and `.markdown` files and optional `.kumi-diagrams.json` configuration.
- **File tree management** - create, rename, and delete folders and diagrams directly from the app.
- **LikeC4** - choose **Files → New → LikeC4 model** or right-click any project folder. Each new model gets a folder with a JSON configuration, a specification, a model and two views. Switch views in the preview, or right-click a folder inside the model and choose **LikeC4 source** to add files. Changes autosave locally, including incomplete edits. Click a validation location to open the affected line.
  - The nearest `likec4.config.json`, `.likec4.config.json` or `.likec4rc` defines the model boundary. Inside a model, use **New view** for a landscape or a view scoped to an existing element. Creation is limited to LikeC4 sources and folders. Existing nested models stay independent. Unconfigured files are opened individually. The editor supports self-contained models with local `.c4`, `.likec4` and `.like-c4` files. External includes, config inheritance and custom excludes are unsupported.
  - Right-click the model or any of its subfolders and choose **Chat with model**. **Ask** discusses the model, **Edit model** requests complete source changes, and **Edit context** targets one selected Markdown file. The configured provider receives the whole model including its JSON configuration, active file, view, diagnostics, selected Markdown and up to eight recent exchanges. The app drops older turns first and blocks requests over 256 KiB. Provider limits may be lower.
  - **Review changes** compares computed views and file diffs. The app checks the proposal locally, requires a matching base and saves a whole-model snapshot before applying all changes together. Proposals can add and update sources only. **Changes → Version history** lets you save or restore the complete set of model sources and configuration, including removing sources absent from the chosen snapshot. Chat and versions are stored locally by folder identity.
- **Excalidraw** - choose **Files → New → Excalidraw drawing** or right-click a folder. Existing `.excalidraw` files open in the same workspace. Edits and pasted images autosave locally. Use **Image** to copy or export PNG and SVG, and **Changes → Version history** to compare and restore snapshots. The app includes the drawing fonts for offline use.
- **Mermaid editor** - the preview renders automatically while you type, and syntax errors are shown immediately.
- **Editor autocomplete** - the app detects the diagram type and suggests Mermaid identifiers, keywords, and directions. Currently supported for flowcharts, sequence diagrams, state diagrams, and ER diagrams.
- **Appearance configuration** - global, project-level, and per-diagram settings for theme, font, background, Mermaid look, and connection curves.
- **Markdown with sketches** - the source and preview scroll together in both directions. Use **Insert sketch** to embed an Excalidraw drawing, Mermaid diagram or LikeC4 view. Select a LikeC4 model and then its view. The Markdown stores a relative reference such as `![Workspace](../architecture/likec4.config.json#workspace)`, where `workspace` is the view ID. The preview reads the current model in the same project. Use **Export PDF** in the Markdown preview and save the document as PDF in the system print dialog.
- **PNG export** - save a diagram as a PNG file or copy the rendered image to the clipboard.
- **Optional AI** - Use local Ollama or an OpenAI-compatible endpoint for Mermaid generation and chat about diagrams, models and their Markdown context.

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
