# Visual: stepper (v1)

An algorithm or procedure shown step by step, with the state after each step.

- One element per step (what happens in it), anchored to the sentence or code line that describes it.
- `body.initial_state`: variable name → value before the first step (strings or numbers, short).
- `body.steps` (1–10): `{"element_id", "state": {...}, "highlight": [names of the variables that changed]}`.
- Use a small concrete input (e.g. 4 numbers) so each state fits on one line. Values are the example's values, not the code being run.
