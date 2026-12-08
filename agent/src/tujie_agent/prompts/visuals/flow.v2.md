# Visual: flow (v2)

A method, pipeline or mechanism drawn as stages with arrows, the way a lecturer sketches "input → … → output" on the board.

- 3–7 steps, in the order the selection gives them (or the order data actually flows, when the text describes a computation).
- Make the arrows mean something: each step names what *happens* ("score every key"), not just a noun.
- For an equation the text describes (attention, a layer, an update rule), the steps are the operations in the order they are applied; anchor each to the words or symbols of the source that state it, and say what the paper's notation stands for in the label or the step after it.
- `body.steps`: element ids in order.
- `body.edges`: `{"source": id, "target": id}` between consecutive steps; add `label_id` only when the selection says what passes between two steps (an element, anchored when possible).
- `body.loops`: only if the selection describes repeating a step (training iterations, recurrent passes).

Worked examples from `contracts/fixtures` are appended below.
