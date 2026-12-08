---
name: to-spec
description: Writes the settled Zeni conversation up as one spec on the epic or issue, without interviewing the user again, and publishes it on the user's yes. Use when shape names it, or when the user asks to turn the conversation into a spec.
model: opus
effort: medium
---

# to-spec

Synthesis, not an interview: everything was settled in `grill`. Use the words in `docs/glossary.md` and respect `docs/adr/`.

1. Read the code the spec touches, so it names real modules and seams.
2. Pick the test seams: the highest existing module interface each behaviour can be tested through, ideally one. Check only this with the user.
3. Draft the spec and show the whole draft:
   ```
   <problem, and the outcome when it's solved>

   ## Behaviour
   - <what the user does and sees, one line each, with its 800x600 behaviour if it has UI>

   ## Decisions
   - <decision and why>

   ## Test seams
   - <interface the tests go through>

   ## Out of scope
   - <item>
   ```
   No file paths or code, except a prototype snippet that records a decision.
4. **Publish** only on a yes to this finished draft; a yes to an earlier question is not that yes. An epic gets the spec as its body. A single ticket's spec goes into `to-tickets`, unpublished.

The repo is public: never put a security finding in it.
