# Visual: code_trace (v1)

A walkthrough of the selected code, line by line. The app shows the code from the source; the code is never run.

- `body.region`: the code region's id.
- One element per step, anchored with a `lines` anchor (1-based lines as numbered in the source, `quote` copied from those lines), labelled with what those lines do.
- `body.steps` (1–12): `{"element_id", "from_line", "to_line", "state"?}` in execution order; `state` holds example variable values after the step (short strings or numbers), using a small example input.
