# CodeMap

Interactive, lazy-loaded codebase visualizer, live runtime tracer, and local security auditor inside VS Code.

## Features

1. **Static Architecture Map (Runs on Open):** Parses JS/TS/React/Next.js/Node files with `@babel/parser` and renders a layered React Flow graph (`Client` -> `API Routes` -> `Logic` -> `Data / DB`).
2. **On-Demand AI File Explainer:** Click any node and press **Explain Role** to summarize that single file via local Ollama (`http://localhost:11434`) or an optional OpenAI-compatible API key, cached in `.codemap/cache.json`.
3. **Live Runtime Tracer & Data Lineage:** Click **Start Live Trace** to spin up a local WebSocket + HTTP `/trace` bridge (`127.0.0.1:4545`), light up active execution paths in real time, and replay steps with the timeline scrubber.
4. **Local Security & Leak Scanner:** Click **Scan Security & Leaks** for an instant AST + Regex audit detecting hardcoded secrets/DB URIs, `.env` missing from `.gitignore`, sensitive fields in `res.json()`, and unprotected write routes.

## Usage

1. Open a JS/TS/React/Next.js/Express workspace in VS Code.
2. Run **`CodeMap: Open Architecture Map`** from the Command Palette (`Ctrl+Shift+P`).
3. Click any file node to inspect connections, AI role summary, security alerts, and runtime data lineage.

## Settings

- `codemap.ollamaUrl` (default: `http://localhost:11434`)
- `codemap.ollamaModel` (default: `llama3.2`)
- `codemap.apiEndpoint` / `codemap.apiKey` / `codemap.apiModel` (optional external LLM)
- `codemap.tracePort` (default: `4545`)
