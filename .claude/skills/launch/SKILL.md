---
name: launch
description: Starts one /ticket session for each ready Zeni ticket in an epic, or for the issue numbers given, and then stops. Use when the user says "/launch <epic>" or "/launch <n> <n>...".
argument-hint: "<epic issue number> | <issue numbers>"
disable-model-invocation: true
model: sonnet
effort: medium
---

# /launch $ARGUMENTS

You start sessions and stop. You don't watch, report on, merge or clean up after them: each `/ticket` session runs to merged on its own.

1. **Pick the tickets.** Issue numbers given: those. An epic given: its tickets labelled `state:ready` whose `Blocked by:` issues are all closed. Skip any ticket that already has an open PR or a live session.
2. **Start one session per ticket**, each with the prompt `/ticket <n>`, its own new worktree, Sonnet at medium effort.
3. **Report** one line per ticket with its session link, and one line for each ticket skipped and why. Then stop.

If the app refuses to start a session (a turn you didn't get from the user), send a push notification naming the tickets, and start them on the user's next message.
