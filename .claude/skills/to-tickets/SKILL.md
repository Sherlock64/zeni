---
name: to-tickets
description: Breaks a settled Zeni idea or epic into vertical-slice GitHub tickets, each sized for one fresh build session with real Blocked by edges, and publishes them on the user's yes. Use when shape names it, or when the user asks to break settled work into tickets.
model: opus
effort: medium
---

# to-tickets

1. Read the settled answers (this conversation, or the wayfinder map on the epic) and the code they touch. Look for prefactoring: make the change easy, then make the easy change.
2. **Slice vertically.** Each ticket carries its own model, command and screen. It can be checked end to end. It fits one fresh `/go` session. Never write a "migration only" or "UI only" ticket.
   - Judge whether a slice is too big or too small for one build. No size thresholds apply until the retro shows data on what is big or small.
   - Split a slice that is one-way and also changes the UI.
3. **Edges.** Each ticket lists the tickets it is truly blocked by. One with no blockers can start now.
4. **Draft** every ticket and show the list. Ask three things: is the size right, are the edges real, should any merge or split. Repeat until the user approves the list.
5. **Publish** in dependency order, each with its labels on the create call itself, so the intake workflow doesn't add a second `state:` label:
   ```bash
   gh issue create --title "<title>" --body-file <file> --label door:<door> --label state:<ready|shaping> [--label size:small]
   ```
   - Use `state:ready` only when nothing blocks the ticket and nothing is left to settle. Otherwise use `state:shaping`.
   - Shaped from one issue that became one ticket → rewrite that issue in place instead of creating one:
     - Run `gh issue edit <n> --title "<title>" --body-file <file>`.
     - Replace its `state:` label the same way.
     - Add the door label.
     - For a small ticket, add `--add-label size:small`.

## Size
Judge each ticket's size by your own best judgement. There is no definition.
- A small ticket has a few files, one clear approach and no risk. It gets:
  - the label `size:small` on the create call
  - a `## Plan` section after Decisions, with the approach and the tests (criterion, test name, file)
- `/go` posts that section as the plan without running the planner.
- Any other ticket gets no size label and no plan.

## Ticket template
```
<one-paragraph problem and outcome>

## Acceptance criteria
- [ ] <observable result>

## Out of scope
- <item>

## Decisions
- <decision and why>

## Plan        (only with size:small)
<approach>
| Criterion | Test name | File |
|---|---|---|

Part of #<epic>
Blocked by: #<n>        (only if true)
```

## Door label
Give each ticket one label.
- `door:one-way`: irreversible or a major UX shift (drops data, removes or changes a feature or setting).
- `door:two-way`: another change can back it out.
- `door:none`: small.
- `door:docs`: docs only.

The repo is public. Never put a security finding in a ticket.
