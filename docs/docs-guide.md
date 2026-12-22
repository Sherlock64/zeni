# Docs guide

How Zeni's docs and skill files are written. Check a change against the items that apply to it.

## Language
Plain technical English, borrowing the useful parts of ASD-STE100 (not its dictionary).
- Short sentences: at most 20 words in a procedure, 25 elsewhere.
- One word per meaning. Pick "import" or "upload", never both.
- One name per thing, taken from `glossary.md`. Add a new term there first.
- Active voice, present tense. "The app saves the file", not "the file will be saved".
- Plain verbs: "use", "start", "show", not "utilise", "initiate", "display".
- One idea per sentence.

## Words to avoid
- Trailing "-ing" phrases that add no fact: "...making it easier to use".
- Vague attributions: "experts say", "it is widely known".
- Banned words: additionally, crucial, delve, enhance, foster, landscape, pivotal, showcase, testament, underscore, vibrant.
- "serves as" and "boasts": write "is" or "has".
- "Not just X but Y".
- Forced triples: list two things or four when that is the count.
- "From X to Y", unless X and Y are the ends of a real scale.
- Abstract metaphor nouns: substrate, vector, primitive, harness, surface, scaffolding, paradigm and similar. Name the actual thing.
- Chatbot phrases ("Great question", "I hope this helps") and praise openers.
- Filler ("in order to", "it is important to note that"). Cut it.
- Adverbs. Delete them or give the number: "slowly" becomes "in 3 seconds".
- More than one hedge ("may") per paragraph.
- Generic conclusions that repeat the section.
- Feelings: say what a thing does, not how it feels.
- A metaphor where a literal phrase exists.

## Punctuation and format
- No em dashes, en dashes or dash-hyphens (` - `), and no parentheses in their place. Use a period or a comma.
- A colon only before a list or an example.
- Arrows are fine in tables and routing lines (`light` → skip the build).
- Sentence-case headings.
- Bold only for a UI label you must find on screen. Never bold every proper noun, and never a bold label that restates its line.
- No emojis. Straight quotes only.

## Structure
- Bullets nest shallowly. One idea per bullet.
- A second clause becomes a sub-bullet, never a semicolon continuation.
- Use a table for a lookup with two or more attributes.
- Give one concrete example per rule.

Example, wrong:
- Run `check.sh task`; it prints the last 40 lines; fix a red check before you commit.

Right:
- Run `check.sh task`.
  - It prints the last 40 lines.
  - Fix a red check before you commit.

## Scope
- Each fact lives in one file. Other files link to it.
- Describe what a thing does and why, not what the code already shows.
- A user guide says how to use the feature. `architecture.md` says where the code lives. `database.md` says what is stored. `glossary.md` defines the terms.

## Public safety
The repo is public. Docs never contain:
- a secret, key, password or recovery code
- a security weakness or how to exploit one
- real account data or real bank files
- a private path or a personal detail

Security findings never go in any repo file, commit, issue, PR, status or changelog entry. They live in `security/findings.md` under the git common directory (`git rev-parse --git-common-dir`), which every worktree shares and git never commits. Keep the folder at 0700 and the file at 0600.
- Append one line per finding: `SB-<issue>-<n> [BLOCK|FIX-HERE|INTAKE] <path>:<line> - Problem: ... Fix: ... Source: #<issue>. Status: open`.
  - `BLOCK` stops the change. `FIX-HERE` is fixed in the same change. `INTAKE` waits for the owner.
- When a fix is pushed, change that entry to `Status: fixed <sha>`. Never edit or delete anything else in the file.
- A PR or issue says only "a security finding".
- A changelog fragment for a security fix gets a neutral bullet, or none.

## Skill files
- Steps are imperative, one condition each: "Red check → stop and tell the user."
- Use the exact label, file and command names.
- Arrows and short tables are fine.
- A rule that changes behaviour belongs in the step it changes, not in a separate note.
