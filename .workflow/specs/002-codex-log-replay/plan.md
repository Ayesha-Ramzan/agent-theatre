# Codex CLI log replay plan

Translate the documented export events into the existing browser player model. Keep source-aware presentation and usage semantics in the importer and UI.

| Task | Owns | Depends on | Criteria |
|---|---|---|---|
| Codex event mapping | New adapter and its unit tests | Official export format | AC-1 |
| Architecture UI | Log mode and token display | Agreed source field | AC-2 |
| Integration | Importer, integration tests and README | Mapping and UI | AC-1–3 |

Run the full project checks and replay a synthetic Codex file and bundled Claude sample in Chromium.

- [Codex non-interactive JSONL export](https://learn.chatgpt.com/docs/non-interactive-mode#make-output-machine-readable)
- [Codex CLI event schema](https://github.com/openai/codex/blob/main/codex-rs/exec/src/exec_events.rs)
