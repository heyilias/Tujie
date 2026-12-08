# Visual: flow (v1)

Use for an ordered process ("first… then… finally…").

- 3–7 steps, in the order the passage gives them.
- `body.steps`: element ids in order.
- `body.edges`: `{"source": id, "target": id}` between consecutive steps; add `label_id` only when
  the passage says what passes between two steps.
- `body.loops`: only if the passage describes repeating a step.

Worked examples from `contracts/fixtures` are appended below.
