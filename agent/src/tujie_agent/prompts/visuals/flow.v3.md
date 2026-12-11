# Visual: flow (v3)

A method, pipeline or mechanism drawn as stages with arrows, the way a lecturer sketches "input → … → output" on the board.

- 3–5 steps, in the order the selection gives them (or the order data actually flows, when the text describes a computation).
- Make the arrows mean something: each step's label names what *happens* in 2–5 words ("Score every key", "Add noise"), so the arrow reads as cause and effect. When the selection names the stage ("encoder", "warmup phase"), lead with that name ("Encoder: compress input").
- For an equation the text describes (attention, a layer, an update rule), the steps are the operations in the order they are applied; anchor each to the words or symbols of the source that state it, and pair the paper's symbol with its meaning in the label ("QKᵀ: match scores").
- `body.steps`: element ids in order.
- `body.edges`: `{"source": id, "target": id}` between consecutive steps; add `label_id` only when the selection says what passes between two steps (an element, anchored when possible).
- `body.loops`: only if the selection describes repeating a step (training iterations, recurrent passes).

Worked examples from `contracts/fixtures` are appended below.
