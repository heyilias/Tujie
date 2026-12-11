# Visual: code_trace (v3)

A walkthrough of the selected code, line by line, like a TA tracing it with a small example. The app shows the code from the source; the code is never run.

- `body.region`: the code region's id.
- One element per step, anchored with a `lines` anchor (1-based lines as numbered in the source, `quote` copied from those lines), labelled with *why* those lines are there ("subtract max: avoids overflow"), not a paraphrase of the syntax. When the step has a standard name or calls a named method, keep that name in the label ("Tokenize: split into ids").
- `body.steps` (2–6): `{"element_id", "from_line", "to_line", "state"?}` in execution order; `state` holds example variable values after the step (short strings or numbers), for one small example input you choose.
- If the code implements an equation from the paper, say which symbol each variable is in its label.
