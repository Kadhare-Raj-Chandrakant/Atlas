<div align="center">

<h1>Atlas</h1>

<a href="https://github.com/Kadhare-Raj-Chandrakant/Atlas">
  <img src="https://readme-typing-svg.demolab.com?font=Inter&weight=400&size=18&duration=3200&pause=1400&color=D4A373&center=true&vCenter=true&width=520&lines=Write+naturally.+Atlas+remembers+everything+else.;Your+local-first+memory+companion.;People%2C+places%2C+projects+%26+nicknames+%E2%80%94+connected+automatically.;Built+with+Tauri%2C+Rust+%26+SQLite+FTS5." alt="Atlas tagline" />
</a>

<br />

<p>
  <img src="https://img.shields.io/badge/Tauri-v2-161B22?style=for-the-badge&logo=tauri&logoColor=D4A373" alt="Tauri v2" />
  <img src="https://img.shields.io/badge/Rust-2021-161B22?style=for-the-badge&logo=rust&logoColor=D4A373" alt="Rust" />
  <img src="https://img.shields.io/badge/SQLite-FTS5-161B22?style=for-the-badge&logo=sqlite&logoColor=34D399" alt="SQLite FTS5" />
  <img src="https://img.shields.io/badge/TypeScript-5.7-161B22?style=for-the-badge&logo=typescript&logoColor=38BDF8" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Local--First-No_Cloud-161B22?style=for-the-badge&logo=lock&logoColor=A78BFA" alt="Local-First" />
</p>

<p>
  <a href="https://github.com/Kadhare-Raj-Chandrakant/Atlas/stargazers">
    <img src="https://img.shields.io/github/stars/Kadhare-Raj-Chandrakant/Atlas?style=flat-square&color=D4A373&labelColor=0D1117" alt="GitHub stars" />
  </a>
</p>

<p>
  <a href="#why-atlas">Why Atlas</a> ·
  <a href="#features">Features</a> ·
  <a href="#how-it-works">How It Works</a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#roadmap">Roadmap</a>
</p>

</div>

<!-- Drop a screenshot at docs/assets/atlas-memory-profile.png and uncomment below:
<p align="center">
  <img src="docs/assets/atlas-memory-profile.png" alt="Atlas Memory Profile" width="900" />
</p>
-->

---

## Why Atlas?

Most journaling apps make you organize your own life—folders, tags, manual links. Most AI chats forget who you are the moment you start a new thread.

- **Zero organizing:** Write plainly in a dark, distraction-free editor. Atlas pulls out people, places, projects, ideas, and tasks automatically.
- **Memory that survives months:** Say *"I ran into Kabs again today"* and Atlas recognizes the nickname, recalls where it all began, and grounds its reply in your real notes—never inventing details.
- **Private by default:** Everything lives in a local SQLite database on your machine. AI runs locally through Ollama, and the app stays fully usable offline.

---

## Features

| | |
| :--- | :--- |
| **Memory Profiles** | Every person, place, project, idea, task, and topic gets a clean profile with mention count, first/last seen dates, connected items, and clickable entry previews. |
| **"Where it all began" Recall** | Even when someone appears across dozens of entries, Atlas pins your earliest mention alongside your most recent ones—both in chat and in explicit searches. |
| **Nicknames & Aliases (`entity_aliases`)** | Teach nicknames once directly in chat (*"Rahu is my nickname for Rahul"*, *"I call Rahul Rahu"*, or *"Rahu = Rahul"*) or inline on a Memory Profile. Saved permanently in SQLite with zero LLM calls. |
| **Multi-Year FTS5 Search** | Journal entries are split into paragraph-level `memory_chunks` indexed by SQLite FTS5 (`bm25` + `snippet`), replacing slow `LIKE` scans with instant ranked retrieval. |
| **In-Page Conversation Mode** | Toggle straight into a calm back-and-forth companion inside the same editor page. Committed turns stay read-only while Atlas streams via Ollama `/api/chat` with background warm-up. |
| **Knowledge Graph & Insights** | Force-directed graph (`d3-force`) with pinch/wheel zoom, type filters, and shared-entry counts—paired with a quiet writing-activity heatmap and frequent pairs view. |

---

## How It Works

```mermaid
flowchart LR
    A["Journal Entry<br/>(Tiptap)"] --> B["Entity Extraction<br/>& Normalization"]
    B --> C["SQLite (WAL)<br/>entries · entities · aliases · FTS5"]
    C --> D["Entity Card<br/>(first + recent + links)"]
    D --> E["In-Page AI Chat<br/>(Ollama /api/chat + offline fallback)"]
```

- **Backend:** Tauri v2 (`src-tauri/`) with Rust `rusqlite` `0.31` (bundled SQLite, WAL mode, append-only migrations at `PRAGMA user_version = 3`).
- **Frontend:** React `18.3`, TypeScript `5.7`, Vite `6`, Tailwind CSS `3.4`, Zustand `4.5`, Tiptap `2.11`, and `d3-force` `3`.
- **AI Layer:** Pluggable provider manager (`aiManager`) talking to local Ollama (`http://localhost:11434/api/chat` with automatic CPU fallback and non-blocking warm-up), degrading gracefully to a rule-based engine when offline.

---

## Quick Start

### Prerequisites
- **Node.js** (18+) and **npm**
- **Rust** (`>= 1.77.2`) and Tauri v2 system prerequisites
- **Ollama** *(optional, for local AI chat)* — e.g. `ollama pull qwen2.5:7b`

### Run in Development

```bash
git clone https://github.com/Kadhare-Raj-Chandrakant/Atlas.git
cd Atlas
npm install
npm run tauri:dev
```

> Always launch with `npm run tauri:dev` (not plain `npm run dev`) so the Rust + SQLite backend runs.

<details>
<summary><strong>Verification, Build &amp; Troubleshooting</strong></summary>

<br />

```bash
# Type-check & production frontend bundle
npm run typecheck
npm run build

# Lint & formatting checks
npm run lint
npm run format:check

# Rust backend check & tests (includes migration, FTS5, Entity Card & alias tests)
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml

# Desktop production build
npm run tauri:build
```

- **Windows Tauri builds:** Ensure Visual Studio Build Tools with the C++ desktop workload (`link.exe`) is installed.
- **No Ollama running?** Atlas still works for journaling, search, Memory Profiles, Insights, Knowledge Graph, and rule-based memory recall.
- **First AI reply feels slow?** Atlas pre-warms your selected model in the background on startup and keeps it alive for 30 minutes. Open **Settings** to confirm the provider is set to **Ollama** and a local model is selected.

</details>

---

## Roadmap

- [x] **Slice 1 — Multi-Year Storage & FTS5 Retrieval:** Foreign-key indexes, idempotent relationship diffs, `memory_chunks`, and BM25 FTS5 search with free-form fallback.
- [x] **Slice 2 — Passive Entity Cards & Anchor Recall:** Word-boundary matching (max 3 cards/turn) with earliest-entry pinning in conversation and explicit recall.
- [x] **Slice 3 — Permanent Nicknames & Aliases:** `entity_aliases` table, zero-token chat teaching hook, and alias resolution across cards and searches.
- [x] **Memory, Insights & Graph Redesign:** Flat dark card grid, Memory Profiles with inline nickname management, clean heatmap/insights, pinch/wheel graph zoom, hover calendar with month picker, and app-wide Back/Forward nav.
- [ ] **Local Embeddings & Semantic Recall:** Meaning-based retrieval across years of notes when exact keywords don't match.
- [ ] **Rolling Long-Term Summaries:** Periodic weekly/monthly digests for richer multi-year companion continuity.

---

<details>
<summary><strong>Star History</strong></summary>

<br />

<p align="center">
  <a href="https://star-history.com/#Kadhare-Raj-Chandrakant/Atlas&Date">
    <img src="https://api.star-history.com/svg?repos=Kadhare-Raj-Chandrakant/Atlas&type=Date&theme=dark" alt="Star History Chart" width="700" />
  </a>
</p>

</details>

<p align="center">
  <sub>Made for quiet thinking and honest memory — everything stays on your device.</sub>
</p>
