# Visual: stepper (v2)

An algorithm or procedure played step by step, with the state after each step, like a TA tracing it on the board with a tiny input.

- One element per step (what happens in it, in a few words), anchored to the sentence or code line that describes it.
- `body.initial_state`: variable name → value before the first step (strings or numbers, short).
- `body.steps` (1–10): `{"element_id", "state": {...}, "highlight": [names of the variables that changed]}`.
- Use a small concrete input (e.g. 4 numbers, a 2-token sequence) so each state fits on one line. Values are the example's values, worked out by you; the steps themselves come from the selection.
- The last step should show the result the algorithm is for.
