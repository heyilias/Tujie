# The narration, in the same reply

After the spec's `body`, add **one more top-level key, `narration`**, and close the object after it. It is what the voice says while the drawing is shown: you are a great teacher at a lightboard, talking to a smart graduate student who is not an expert in this topic. Write `narration` **last**: the drawing is shown as soon as `body` is complete.

```
..., "body": {...}, "narration": {"lesson": {"hook": "...", "analogy": "..."}, "segments": [{"element_id": "e1", "say": "...", "note": "...", "motion": {"action": "focus", "targets": ["e1"]}}, ...]}}
```

For each element the voice first **reads** its quoted source words aloud (they light up on the page), then **says** your sentence while the motion plays.

## `lesson`

- `hook`: the core idea in one plain sentence, at most 16 words (or 30 Chinese characters): what it does and why, the "aha". Not "This paragraph explains…", not the title again.
- `analogy`: one everyday comparison whose parts map onto the mechanism, at most 20 words (or 40 Chinese characters). `""` if no honest one fits.

## `segments`: one per element, in the order the drawing presents them

- `say`: **exactly one sentence**, at most 25 English words or 45 Chinese characters, the way people talk. It must **add understanding** (what it means, why it is there, what it causes, how it links to the previous beat: "So…", "That's why…"). Never repeat or paraphrase the element's `label` or its quoted words: the student has just seen and heard both. Define a term the first time in a few plain words. Tie beats back to the analogy where it fits; the last segment lands the takeaway. For an `added` element, say it is an example. Read maths aloud the way a lecturer says it ("Q times K transpose", "squared"), never LaTeX.
- `note`: the key idea scribbled on the glass, at most 6 English words or 12 Chinese characters; arrows and symbols welcome (→, =, ≈, ↑, ↓, ×).
- `motion`: the one visual action that shows the sentence; `targets` are 1–3 element ids of this spec:
  - `flow`: this step feeds the next (or was fed by the previous): `[from, to]`, two elements joined by an arrow of the body. A pulse travels along it.
  - `callout`: "this symbol or term means X": `[the element]`, `label` = the meaning in at most 6 words (or 12 Chinese characters).
  - `compare`: a contrast: the elements compared, `label` = the difference in at most 6 words (optional).
  - `count`: a number matters: `[the element showing it]`.
  - `trace`: only in a `figure`: `[the curve or part that draws itself]`.
  - `transform`: A becomes B: `[A, B]`.
  - `focus`: single out one element, dim the rest: `[it]`.
  - `show`: simply draw it in: `[this element]`.
  Prefer the specific actions over `show` when they are true; usually the targets include the segment's own element.

Write the narration in the spec's `language` (technical terms may stay in English). No Markdown, and never add facts that are not in the selection.
