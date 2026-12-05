# 003 Live providers, GIF and Roman Urdu release

Status: IMPLEMENTED · Tier: 3

- AC-1. Local Codex and Gemini sessions are listed, followable and replayable with the matching agent identity. Claude Code retains existing support.
- AC-2. The Stage can generate a bounded GIF from a local replay or bundled demo.
- AC-3. Stage educational text and notes can switch to Roman Urdu without changing the original transcript.
- AC-4. The private GitHub repository receives a verified branch and static Pages workflow. Validate the package locally and check release prerequisites.

## Plan

Implement provider parsers and local discovery using upstream formats, extend the shared live protocol, and keep Stage export and language UI independent. Run integrated tests and browser smoke against synthetic fixtures. Distinguish code delivery from registry permissions and account-plan requirements.

## Evidence and release status

- 30 tests passed. Type checking, production build, static build and the secret scan passed. Optional Semgrep was unavailable.
- Chromium verified Codex live append, Gemini snapshot replacement, Stage replay, persistent Roman Urdu notes and GIF download. ImageMagick decoded the demo GIF as 43 frames.
- The npm archive was packed and inspected. Registry authentication and ownership of the proposed `@ayesha-ramzan` scope are required for publication. The unscoped name belongs to an existing package.
- GitHub returned HTTP 422 when enabling Pages for the private repository under its current plan. The dispatchable workflow builds only the static demo.

## Sources

- [Codex rollout persistence](https://github.com/openai/codex/blob/main/codex-rs/rollout/src/policy.rs)
- [Gemini CLI session management](https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/session-management.md)
- [Gemini CLI session formats](https://github.com/google-gemini/gemini-cli/blob/main/packages/core/src/services/chatRecordingTypes.ts)
- [GitHub Pages plan requirements](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)
