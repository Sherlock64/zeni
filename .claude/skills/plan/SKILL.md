---
name: plan
description: The /ticket step that plans one Zeni issue through the planner agent, posts the plan on the issue and stops for the user on a risky plan. Use only when the ticket router names it.
user-invocable: false
---

# plan

1. Run a fresh `planner` with the issue number and the worktree path. On a later round, also give it the posted plan and what went wrong.
2. Post its plan on the issue as one comment headed `/ticket plan`.
3. **Risk gate.** Stop for the user when the issue is `door:one-way`, or the plan adds a dependency, includes a migration, touches crypto, keyring, security or accounts code, deletes or rewrites user data, changes an existing setting's behaviour, or changes more than ~15 files. Set `state:needs-human` with a comment naming the reason (more than ~15 files: suggest a split). Then stop. When the user says go on, continue at step 4. If they approved a dependency, add "Dependency approved: <name>" to the plan comment.
4. Set `state:building`. Next: `test`.
