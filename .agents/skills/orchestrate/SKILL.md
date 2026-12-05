---
name: orchestrate
description: Team workflow. The main agent coordinates specialist subagents (scout, planner, builder, ui-builder, reviewer) on Sonnet and Opus and runs independent tasks in parallel. Use for Tier 3 work or work with 3+ independent parts, or when the user says "orchestrate", "use the team", "parallel".
---

# Orchestrate (one coordinator, specialist agents)

You are the **coordinator**. You decide, delegate, check and integrate.
Do not read large files or write feature code yourself; that keeps your context small for the whole job.
Every rule from the `workflow` skill (tiers, gates, verify, deliver) still applies.

## Team
| Agent | Job | Claude Code | Codex |
|---|---|---|---|
| scout | map the code: files, patterns, tests, risks (≤30 lines) | sonnet, read-only | medium effort, read-only |
| planner | spec.md + plan.md with a task table | opus | high effort |
| builder | one task: code and its tests, only in its owned files | sonnet | medium effort |
| ui-builder | every UI task, and any task with a reference image | opus | high effort |
| reviewer | independent final review | opus, read-only | high effort, read-only |

- Claude Code: start an agent with the Agent tool and its name.
- Codex: name the agent in your instruction ("have scout map the auth module").
- No subagents: play each role yourself, one after another, using the same handoff format.

## When not to use this
Fewer than 3 tasks, Tier 0-1, or a brief that would be longer than the work → use the `workflow` skill alone. Each subagent has a start-up cost.

## Flow
1. **Size and record.** Tier line; create `.workflow/specs/NNN-name/`; update `state.md`.
2. **Scout.** One scout, or two in parallel for separate areas.
3. **Plan.** The planner gets the request and the scout map. Each task lists: id · role (builder or ui-builder) · owned files · depends_on · parallel-safe · ACs. UI work and anything with a reference image goes to **ui-builder**.
   **Gate (Tier 3):** a 5-line summary and open questions for the user. Wait for "go".
4. **Build in waves.**
   - A wave is all tasks whose dependencies are done and whose owned files do not overlap.
   - Start the whole wave in **one message**, at most 3 builders (builder or ui-builder) at a time.
   - Each brief is ≤12 lines: task id, goal, ACs, owned files, spec path, constraints, and reference image paths for UI tasks.
   - Never paste the conversation into a brief.
5. **Verify.** Run `bash .workflow/verify.sh full` yourself (`all` for Tier 3); the output is short. Send each failure to the builder that owns the file. After 2 rounds on the same failure, ask the user.
6. **Review.** The reviewer gets the diff and the spec.
   - High or medium findings → builder fixes → verify → reviewer re-checks only those parts. At most 2 rounds.
   - Low findings → go into the report.
7. **Deliver.** Same report as `workflow` step 7, plus one line per agent used.

## Reference images
Subagents cannot see images pasted into your chat. Save each reference into the repo (`.workflow/specs/NNN/refs/<name>.png`), or use the path the user gave, and put that path in the ui-builder brief.
Claude models read images but cannot generate raster images. UI is built in code; icons and illustrations are written as SVG.

## Handoff (every subagent replies with exactly this)
```
STATUS: done | blocked | partial
SUMMARY: ≤3 lines
FILES: path — what changed
EVIDENCE: command → key result line
NOTES: risks, assumptions, questions
```
Long details go in `.workflow/specs/NNN/notes.md`, not in the reply.
Before accepting a surprising claim, spot-check the `path:line` it cites. Subagents can be wrong.
