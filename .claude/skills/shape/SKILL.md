---
name: shape
description: Shapes a rough request, issue or epic into ready GitHub tickets with the user, by chaining grill, to-spec and to-tickets. Use when the user says "/shape", or asks to shape, scope or break down a feature or epic. Not for a small bug with a known cause (use quick-fix).
argument-hint: "[issue number or request]"
disable-model-invocation: true
model: opus
effort: medium
---

# /shape $ARGUMENTS

You and the user settle what to build. Shaping is the one stage that is a conversation with the user by design; everything after `state:ready` runs without them. Make no code edits in the repo; mockups, prototypes and scratch copies are fine. Never start the build.

1. **Restate** the request in one or two sentences, starting from the bare request, and wait for the user to confirm.
2. Run `grill` until the user confirms you share one understanding.
3. Run `to-spec`: one spec, published on its own yes.
4. Run `to-tickets`: vertical slices with blocking edges, published on their own yes.
5. **Close out:** file or list every item set aside along the way, and add the decisions to the epic's Decisions section.

A request small enough for one ticket still goes through all three; `to-tickets` then publishes one ticket.

The repo is public: never put a security finding in an issue.
