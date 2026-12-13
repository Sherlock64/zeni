---
name: plan
description: The /go step that plans one Zeni issue through the planner agent (or the ticket's own `## Plan`), posts the plan on the issue and stops for the user on a new dependency or a plan bigger than asked. Use only when the /go router names it.
user-invocable: false
---

# plan

1. A `/go plan` comment already exists and this isn't a later round → go to step 4. An answer the user has since given to its stop is the go on.
2. The issue has a `size:small` label and a `## Plan` section (approach and tests) → skip the planner and use that section as the plan. Otherwise run the session's `planner` (see `go`, Session agents) with the issue number and the worktree path. On a later round, resume it with the posted plan and what went wrong.
3. Post the plan on the issue as one comment headed `/go plan`. End it with a `Progress` checklist: `- [ ] Tests`. Later steps add findings to it.
4. **Stops.** Stop for the user only when the plan adds a dependency, or is bigger than asked.
   - Add `state:needs-human` with a comment that names the dependency, or lists the plan's questions. Then stop.
   - The user says go on → continue at step 5.
   - They approved a dependency → add "Dependency approved: <name>" to the plan comment.
   - Anything else, including a change to stored data, is only noted in the plan.
5. Next: `test`. A `door:docs` ticket lists no Tests → tick `Tests` and go to `docs`.
