# 002 Codex CLI log replay

Status: DONE · Tier: 2

Replay a Codex `exec --json` export in the Architecture view. Use the existing browser import and normalized event player.

## Acceptance criteria

- AC-1. A valid Codex CLI export produces ordered replay steps for turn start, command and outcome, assistant reply and turn totals. Malformed lines and unsupported records do not prevent playback of valid events.
- AC-2. The Architecture view identifies Codex CLI and explains file-order playback. The UI shows aggregate tokens without inferring the original prompt, turn duration, permission decisions, or context occupancy.
- AC-3. The Claude sample importer, simulator and existing live path retain their behavior. Files stay in the browser.

Out of scope: interactive Codex session discovery, Stage live support and Gemini.

## Evidence

- AC-1. Unit and integration tests cover file order, command lifecycle, separate usage reports, failed exports, and malformed records.
- AC-2. Chromium replayed the bundled sample from a nested static URL and showed reported token values with the context meter hidden.
- AC-3. Chromium replayed an uploaded fixture without making a request and verified the existing Claude sample and simulator. The full project checks passed and the independent reviewer approved.
