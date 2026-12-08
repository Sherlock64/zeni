---
name: plan
description: The /ticket step that plans one Zeni issue through the planner agent, posts the plan on the issue and stops for the user on a new dependency or a plan bigger than asked. Use only when the ticket router names it.
user-invocable: false
---

# plan

1. Run a fresh `planner` with the issue number and the worktree path. On a later round, also give it the posted plan and what went wrong.
2. Post its plan on the issue as one comment headed `/ticket plan`.
3. **Stops.** Stop for the user only when the plan adds a dependency, or is bigger than asked. Set `state:needs-human` with a comment naming the dependency, or listing the plan's questions. Then stop. When the user says go on, continue at step 4. If they approved a dependency, add "Dependency approved: <name>" to the plan comment. Anything else, including a change to stored data, is only noted in the plan.
4. Set `state:building`. Next: `test`.
