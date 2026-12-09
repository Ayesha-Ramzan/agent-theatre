# Work state (save point)
<!-- Update at each phase so any fresh session (or another agent) can resume.
When work is finished, reset to "Active: none" (this keeps the SessionStart hook silent).
Format while active:
Active: <task title>
Tier: <0-3> · Phase: understand | spec | plan | build | verify | review | deliver
Spec: .workflow/specs/NNN-name/
Done: <ticked items>
Next: <next concrete step>
Blockers: <none | question>
Last verify: <summary line>
-->
Active: none

Last completed: [Run Debugger: rewind, edit & re-run, run diff](specs/004-run-debugger/spec.md)
