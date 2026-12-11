---
name: plan
description: The /ticket step that plans one Zeni issue through the planner agent, posts the plan on the issue and stops for the user on a new dependency or a plan bigger than asked. Use only when the ticket router names it.
user-invocable: false
---

# plan

1. A `/ticket plan` comment already exists and this isn't a later round → go to step 4. An answer the user has since given to its stop is the go on.
2. Run a fresh `planner` with the issue number and the worktree path. On a later round, also give it the posted plan and what went wrong.
3. Post its plan on the issue as one comment headed `/ticket plan`, ending with a `Progress` checklist: `- [ ] Tests`, then one `- [ ] Piece <k>` per piece.
4. **Stops.** Stop for the user only when the plan adds a dependency, or is bigger than asked. Add `state:needs-human` with a comment naming the dependency, or listing the plan's questions. Then stop. When the user says go on, continue at step 5. If they approved a dependency, add "Dependency approved: <name>" to the plan comment. Anything else, including a change to stored data, is only noted in the plan.
5. Next: `test`.
