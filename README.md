<div align="center">

<img src="public/atlas-logo.png" alt="Atlas logo" width="110" />

# Atlas — Local-First Personal Memory & AI Journal

### **Write Naturally. Atlas Remembers the People, Places, Projects, Nicknames & Connections Automatically.**

[![Tauri](https://img.shields.io/badge/Tauri-v2-24C8DB?style=for-the-badge&logo=tauri&logoColor=white)](https://tauri.app/)
[![Rust](https://img.shields.io/badge/Rust-2021-DEA584?style=for-the-badge&logo=rust&logoColor=black)](https://www.rust-lang.org/)
[![SQLite](https://img.shields.io/badge/SQLite-FTS5_BM25-003B57?style=for-the-badge&logo=sqlite&logoColor=white)](https://www.sqlite.org/fts5.html)
[![React](https://img.shields.io/badge/React-18.3-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Ollama](https://img.shields.io/badge/Ollama-Local_AI-000000?style=for-the-badge&logo=ollama&logoColor=white)](https://ollama.com/)
[![License](https://img.shields.io/badge/License-MIT-yellow.svg?style=for-the-badge)](LICENSE)

<br/>

[![Download Atlas](https://img.shields.io/badge/Download-Atlas_Latest_Release-6366F1?style=for-the-badge&logo=github&logoColor=white)](https://github.com/Kadhare-Raj-Chandrakant/Atlas/releases/latest)

<!-- Visual Showcase: drop screenshots/GIFs into docs/assets/ and uncomment
<br/>

### 🌟 In-Page Conversation Mode & Memory Profile
![Atlas Memory Profile](docs/assets/atlas-memory-profile.png)
*Atlas recognizing people, nicknames, first mentions, and connected entities directly inside the journal.*
-->

</div>

---

## 📌 Table of Contents
- [Executive Summary](#-executive-summary)
- [The Fundamental Problem](#-the-fundamental-problem)
- [System Architecture](#-system-architecture)
- [Core Technological Pillars](#-core-technological-pillars)
  - [1. SQLite Storage, Indexing & FTS5 Chunked Retrieval](#1-sqlite-storage-indexing--fts5-chunked-retrieval)
  - [2. Passive Entity Cards & Anchor-Preserving Recall](#2-passive-entity-cards--anchor-preserving-recall)
  - [3. Permanent Nicknames & Aliases (`entity_aliases`)](#3-permanent-nicknames--aliases-entity_aliases)
  - [4. In-Page Conversation Mode & Local AI Provider System](#4-in-page-conversation-mode--local-ai-provider-system)
  - [5. Memory Profiles, Insights & Force-Directed Knowledge Graph](#5-memory-profiles-insights--force-directed-knowledge-graph)
- [Download Atlas](#-download-atlas)
- [Quick Start Guide](#-quick-start-guide)
- [Repository Structure](#-repository-structure)
- [Comparison Matrix](#-comparison-matrix)
- [Roadmap](#-roadmap)
- [Author & Git Remote](#-author--git-remote)

---

## 🌟 Executive Summary

Personal journaling breaks down when users are forced to maintain folders, tags, and manual backlinks. Conversational AI breaks down in the opposite direction: every new session forgets the people in your life, drifts into generic replies, or sends private thoughts to the cloud.

**Atlas** is a **local-first desktop application** built with **Tauri v2**, **Rust (`rusqlite` bundled SQLite + FTS5)**, and **React/TypeScript**. Users simply write naturally in a dark-mode Tiptap editor. Behind the scenes, Atlas extracts entities (`Person`, `Place`, `Project`, `Idea`, `Task`, `Date`, `Topic`), builds an idempotent co-occurrence graph, indexes paragraph-level chunks in **SQLite FTS5**, and resolves permanent nicknames via **`entity_aliases`**. When you switch into **Conversation Mode** inside the same editor page, Atlas uses compact **Entity Cards** and structured local **Ollama `/api/chat`** calls so that months later, casually mentioning a name or nickname still brings back who they are and *where it all began*—with zero cloud dependency.

---

## 🎯 The Fundamental Problem

```
┌───────────────────────────────────────┬────────────────────────────────────────┐
│        Traditional Note Apps          │        Standard AI Chat Windows        │
├───────────────────────────────────────┼────────────────────────────────────────┤
│ ❌ Manual folders, tags & backlinks   │ ❌ Forgets people & context per chat   │
│ ❌ Static keyword search (no memory)  │ ❌ Invents details when context drops  │
│ ❌ Friction kills daily writing habit │ ❌ Sends private journals to the cloud │
└───────────────────────────────────────┴────────────────────────────────────────┘
                                    │
                                    ▼
┌────────────────────────────────────────────────────────────────────────────────┐
│                      Atlas (Local-First Memory Engine)                         │
├────────────────────────────────────────────────────────────────────────────────┤
│ ✅ Zero manual organizing — write naturally, graph & index build automatically │
│ ✅ FTS5 BM25 chunk retrieval + pinned earliest mention ("Where it all began")  │
│ ✅ Compact Entity Cards + permanent nicknames (entity_aliases) in local SQLite │
│ ✅ Optional local Ollama /api/chat with full rule-based offline fallback       │
└────────────────────────────────────────────────────────────────────────────────┘
```

---

## 🏗️ System Architecture

```mermaid
flowchart LR
    UI["Tiptap Editor &<br/>Conversation Mode"] --> PIPE["Memory Pipeline<br/>(Extract · Normalize · Resolve)"]
    PIPE --> IPC["Tauri v2 IPC<br/>(invoke commands)"]
    IPC --> DB["Rust + SQLite (WAL)<br/>entries · entities · relationships<br/>entity_aliases · memory_chunks · FTS5"]
    DB --> CARD["Compact Entity Card<br/>(origin + count + recent + links)"]
    DB --> FTS["BM25 FTS5 Chunk Search<br/>(snippet + rank)"]
    CARD --> AI["Local AI Layer<br/>(Ollama /api/chat + Offline Fallback)"]
    FTS --> AI
    AI --> UI
```

### Architectural Rules
- **Strict layering:** React components never call `invoke()` directly; all IPC goes through typed service modules (`*-service.ts`).
- **SQL isolation:** All queries and migrations live exclusively in Rust (`src-tauri/src/repositories/` and `src-tauri/src/database/`).
- **Feature-scoped state:** Each vertical slice owns its Zustand store; cross-view navigation lives in `shared/store/app-store.ts` with bounded Back/Forward history.
- **Graceful offline degradation:** Atlas stays fully functional for journaling, search, Memory Profiles, Insights, Knowledge Graph, and rule-based recall even when Ollama is offline.

---

## ⚙️ Core Technological Pillars

### 1. SQLite Storage, Indexing & FTS5 Chunked Retrieval
- **WAL mode & foreign keys enabled** (`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;`), with append-only migrations currently at `PRAGMA user_version = 3`.
- **Dedicated performance indexes:** `idx_entities_type_value`, `idx_entry_entities_entity_id`, `idx_relationships_entity_b_id`, `idx_memory_chunks_entry_id`, `idx_memory_chunks_date`, and `idx_entity_aliases_entity_id`.
- **Idempotent relationship diffing:** `save_entities_tx` wraps entity persistence in a single SQLite transaction and applies `update_relationships_diff` (symmetric pair delta) so re-saving or editing an entry **never** inflates edge weights.
- **Paragraph-level FTS5 index:** Entries are deterministically chunked (`chunk_entry_text`) into `memory_chunks` and synced via SQLite triggers into `memory_chunks_fts` and `entries_fts` (`unicode61`). `search_memory_chunks` returns BM25-ranked snippets with sanitized, stopword-aware FTS5 queries—and free-form questions fall back to FTS5 instead of returning empty arrays.
- **Bounded projections:** Retrieval commands omit `content_html`, enforce `LIMIT`, and use date-range bounds (`>=` / `<`) instead of `LIKE`.

### 2. Passive Entity Cards & Anchor-Preserving Recall
- **Compact Entity Cards (`build_entity_card`):** When a known entity name appears in a casual chat message (matched with case-insensitive word boundaries, ignoring common greeting/filler terms), Atlas injects up to **3 compact Entity Cards** containing:
  - Canonical name & type
  - Total mention count, `first_date`, and `last_date`
  - **Origin snippet** (`ORDER BY date ASC LIMIT 1` — *"Where it all began"*)
  - Top 3 co-occurring/linked entities
  - Up to 3 most recent snippets (deduplicated against the first mention)
- **Anchor-preserving explicit recall:** Both `find_entries_by_entity_name` and `retrieveMemory` always pin the **oldest entry (`ASC LIMIT 1`)** alongside the newest entries when results exceed 10—so an entity's beginning is never truncated away after months of writing.
- **Anti-hallucination rule:** System prompts explicitly treat attached Entity Cards as ground truth for dates, counts, and history, forbidding invented memories outside provided snippets.

### 3. Permanent Nicknames & Aliases (`entity_aliases`)
- Dedicated SQLite table mapping `alias_normalized (UNIQUE)` → `entities.id` permanently on disk.
- **Zero-token chat teaching hook:** `parseAliasTeaching` in `ai-conversation.ts` deterministically handles explicit phrases (*"Rahu is my nickname for Rahul"*, *"Rahu is short for Rahul"*, *"my nickname for Rahul is Rahu"*, *"Rahu = Rahul"*, *"I call Rahul Rahu"*) with stopword/time-word guards—returning an immediate confirmation or honest "not in your journal yet" notice with **zero LLM hallucination**.
- **Unified resolution:** Both `get_matching_entity_cards` (deduplicated by `entity_id`) and `find_entries_by_entity_name` resolve aliases transparently—with strict word-boundary checks so `"mom"` never false-matches inside `"moment"`.
- Also manageable directly inline via **`+ Add nickname`** on any **Memory Profile**.

### 4. In-Page Conversation Mode & Local AI Provider System
- **Shared Notebook surface:** Clicking the floating circular AI button transforms the Today editor directly into Conversation Mode—showing what you just wrote under `Today's journal` and automatically responding right away.
- **Read-only committed history:** A ProseMirror `convoLockPlugin` (`filterTransaction`) strictly protects `Today's journal`, `You` / `Atlas` labels, and committed Atlas replies from `Backspace`, `Delete`, `Cut`, `Paste`, `Drop`, and `Undo`, while keeping text selection and copying working.
- **Click-safe streaming:** Clicking or selecting text in the chat never cancels Atlas's reply (only `Escape` or actual typing interrupts), and streamed sentences land cleanly inside Atlas's reply block without hijacking your cursor.
- **Session-aware reopen behavior:** Reopening Atlas later the same day keeps earlier saved notes quietly as background context (`earlierContext`) without dumping them back onto the Conversation Mode page.
- **Hardened Ollama provider (`localhost:11434`):** Structured **`/api/chat`** messages (`system`/`user`/`assistant`), NDJSON line buffering across chunks, automatic **non-blocking startup warm-up** (`keep_alive: '30m'`), smart default model selection (prefers strong local chat models like `qwen2.5:7b` over tiny 1B or coder-only models), and an automatic **6s first-byte GPU-stall → CPU (`num_gpu: 0`) fallback**.

### 5. Memory Profiles, Insights & Force-Directed Knowledge Graph
- **Memory (formerly Entities):** Searchable 2-column card grid with `Most mentioned` / `A–Z` sort, category filter pills with live counts (`Dates` hidden by default), and rich **Memory Profile** pages displaying alias pills, `Mentions / First mentioned / Last mentioned` stats, *"Where it all began"* origin card, clickable `Connected to` chips, and recent entry previews.
- **Memory Insights:** Editorial dark-mode summary strip, local-timezone-safe 12-month writing activity heatmap (with month labels & legend), proportional hairline frequency panels, `Often mentioned together` pairs, and recent entries.
- **Knowledge Graph & Memory Explorer:** Interactive `d3-force` graph with native non-passive **trackpad pinch/wheel zoom**, auto-fit on load, category filter toggles, highlighted link counts, a clean click-to-inspect side card (`Focus` / `Profile →`), and quick-pick starter items in neighborhood mode.
- **Hover Calendar & Month Picker:** Hovering over the date header opens the calendar; clicking the month title switches to a 3×4 month grid with real per-month page counts, year arrows, and inline entry previews on day hover.
- **App-Wide Navigation History:** Back/Forward buttons in the top bar (plus hardware mouse side-button support) with a bounded 50-entry stack.

---

## 📥 Download Atlas

Download the installer for your OS from **[GitHub Releases](https://github.com/Kadhare-Raj-Chandrakant/Atlas/releases/latest)** — no coding or terminal required.

| Platform | Installer | Install Notes |
|:---|:---|:---|
| **Windows** | `Atlas_*_x64-setup.exe` | Keep the default install folder for a no-admin install and automatic Desktop shortcut. Because releases are currently unsigned, click **More info → Run anyway** if SmartScreen prompts. |
| **Linux** | `.AppImage` or `.deb` | Make the `.AppImage` executable and launch it, or install the `.deb` package with your software manager. |
| **macOS** *(Apple Silicon)* | `.dmg` | Open the `.dmg` and drag **Atlas** into **Applications**. |

> **Local AI with one click:** Journaling, Memory Profiles, Insights, Search, and Knowledge Graph work offline out of the box. When you want local AI chat, click **Enable Atlas AI** inside the app — it checks for an existing Ollama install and handles setup without a terminal.

---

## 🚀 Quick Start Guide

### Prerequisites
- **Node.js** `18+` and **npm**
- **Rust** `>= 1.77.2` (with Tauri v2 OS build tools; on Windows, Visual Studio Build Tools with C++ desktop workload)
- **[Ollama](https://ollama.com/)** *(optional, for local AI chat)* — e.g. `ollama pull qwen2.5:7b`

### Run in Development
```bash
git clone git@github.com:Kadhare-Raj-Chandrakant/Atlas.git
cd Atlas
npm install
npm run tauri:dev
```
> Always launch with **`npm run tauri:dev`** (not plain `npm run dev`) so the Rust backend and SQLite/FTS5 database run alongside the UI.

### Verification & Production Build
```bash
# Frontend checks & build
npm run typecheck
npm run lint
npm run format:check
npm run build

# Rust checks & tests (migration v1→v3, FTS5, Entity Cards, aliases, e2e memory)
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml

# Desktop production bundle
npm run tauri:build
```

---

## 📂 Repository Structure

```text
Atlas/
├── README.md                              # Project documentation & architecture overview
├── package.json                           # Frontend scripts & dependencies (React 18, Tiptap, d3-force)
├── docs/                                  # Permanent architecture rules, state & changelog
│   ├── AI_SPEC.md
│   ├── PROJECT_STATE.md
│   └── CHANGELOG.md
│
├── src-tauri/                             # Rust / Tauri v2 Backend
│   ├── Cargo.toml                         # rusqlite 0.31 (bundled SQLite + FTS5), tauri 2, serde, uuid
│   ├── tests/
│   │   └── e2e_memory.rs                  # End-to-end memory persistence verification
│   └── src/
│       ├── lib.rs                         # Tauri builder, DB setup & invoke handler registration
│       ├── database/connection.rs         # SQLite WAL, schema, triggers, v2/v3 migrations & unit tests
│       ├── models/mod.rs                  # Serde camelCase models (Entry, EntityCard, EntityAlias, etc.)
│       ├── repositories/mod.rs            # All SQL, FTS5 chunking, idempotent diffs & card queries
│       └── commands/mod.rs                # Thin Tauri IPC command handlers
│
└── src/                                   # React 18 + TypeScript Frontend
    ├── App.tsx                            # Shell, sidebar navigation & view routing
    ├── core/memory/                       # Domain logic (no React UI)
    │   ├── entry-service.ts               # Save/load entry IPC & pipeline trigger
    │   ├── normalization/index.ts         # Block-aware stripHtml, tokenization & stopword list
    │   ├── extraction/extractors/         # Heuristic extractors (Person, Place, Project, Idea, Task, Topic, Date)
    │   ├── pipeline/stages/               # Extraction → normalization → resolution → persistence
    │   └── entities/service.ts            # Typed IPC wrappers for Memory Profiles, cards & aliases
    ├── shared/
    │   ├── layout/                        # AppShell, Sidebar, TopBar (Back/Forward), MainContent
    │   └── store/app-store.ts             # Cross-view navigation stack (max 50 entries)
    └── features/
        ├── editor/                        # TodayPage, Tiptap Editor, Living Ink, convoLockPlugin, Calendar
        ├── entities/                      # Redesigned Memory grid & Memory Profile detail view
        ├── insights/                      # Memory Insights dashboard & local-timezone heatmap
        ├── graph/                         # Force-directed Knowledge Graph & Memory Explorer
        ├── search/                        # Unified local FTS5 search view
        ├── ai/                            # AIProviderManager, Ollama (/api/chat + warm-up + CPU fallback), store
        └── assistant/                     # Query Router, FTS5 retrieval, Entity Cards, alias hook, prompts
```

---

## 📊 Comparison Matrix

| Capability | Traditional Note Apps | Standard AI Chat Windows | **Atlas** |
|:---|:---:|:---:|:---:|
| **Manual Organization** | Required (folders/tags) | None | **None (Automatic Extraction)** |
| **Long-Term People & Place Recall** | Manual search only | Lost between sessions | **Automatic Entity Cards + Origin Pin** |
| **Nickname / Alias Memory** | Manual linking | Forgotten | **Permanent (`entity_aliases` in SQLite)** |
| **Full-Text Search Scale** | App-dependent | N/A | **SQLite FTS5 BM25 over Paragraph Chunks** |
| **In-Page Journal Collaboration** | Separate plugin/window | Separate web app | **Built into the Same Editor Surface** |
| **Privacy & Offline Support** | Varies | Cloud required | **100% Local-First + Offline Rule Fallback** |

---

## 🧭 Roadmap

- [x] **Slice 1 — SQLite Indexing, Write Correctness & FTS5 Retrieval** (`memory_chunks`, `entries_fts`, `memory_chunks_fts`, idempotent relationship diffs, bounded projections)
- [x] **Slice 2 — Passive Entity Cards & Anchor-Preserving Recall** (word-boundary matching, max 3 cards/turn, pinned earliest mention)
- [x] **Slice 3 — Permanent Nicknames & Aliases** (`entity_aliases` table, zero-token chat teaching hook, unified resolution)
- [x] **UI & UX Polish Pass** (Memory Profiles, Insights heatmap, Knowledge Graph gesture zoom + inspector, read-only chat turns, hover calendar + month counts, Back/Forward nav, Ollama warm-up)
- [ ] **Local Embeddings & Semantic Recall** — meaning-based retrieval when exact keywords don't match across years of entries
- [ ] **Rolling Long-Term Summaries** — periodic weekly/monthly digests for deeper multi-year continuity
- [ ] **Real Hero Screenshots / Demo GIF** — live captures in `docs/assets/`

---

## 👤 Author & Git Remote

- **Author**: Chandrakant Raj Kadhare
- **Repository**: [`git@github.com:Kadhare-Raj-Chandrakant/Atlas.git`](https://github.com/Kadhare-Raj-Chandrakant/Atlas)
- **License**: Released under the [MIT License](LICENSE).

<div align="center">
<i>Built for local-first personal memory — write naturally, keep everything on your device.</i>
</div>
