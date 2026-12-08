---
name: grill
description: Interviews the user about a Zeni plan, feature or design in rounds of decisions, each with a recommended answer, until nothing is left to decide. Use when shape names it, or when the user asks to be grilled on a plan or design.
model: opus
effort: medium
---

# grill

Settle every decision the work needs, and only decisions: facts are yours to find.

1. **Facts first.** Before asking anything, find what the code, the issues and the docs can tell you: use `investigate`, or an `Explore` subagent for a wide search. Never ask the user something the repo answers. Say what you couldn't verify.
2. **Map the decisions** as a tree: which decisions depend on which. What the user does, what they see, what happens to existing data, and what is out of scope are always on it.
3. **Ask in rounds.** Each round asks the open decisions whose parents are settled, at most five, in prose, numbered, one line each where possible, each with your recommended answer, worded so "yes" accepts it. Start from the bare request: propose nothing it doesn't need, and prefer the user staying in control over automatic action on existing data.
4. **UI decisions** get a prototype before they're settled: a mockup, or a scratch copy of the front end on the fake backend on its own Vite port. Show every option at real sizes, 800x600 included.
5. Each answer reshapes the tree. Repeat until no decision is open and the user confirms you share one understanding.

The result stays in the conversation. Act on nothing until the user confirms.
