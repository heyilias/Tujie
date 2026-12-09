# Visual: formula (v3)

An equation the student can play with: one slider per variable and a live plot, so they *feel* how the result responds. Use it when varying a variable teaches something (a loss, a scaling law, a learning-rate schedule, a physical law).

- One element per variable, labelled with what it means **in this paper** ("d_k: key dimension", "T: temperature"), anchored to where the selection writes or defines it; one element for the result, set as `body.result_element_id`.
- If the selection says why the formula has its shape (a scaling factor, a normalisation), add an element for that idea, anchored to those words.
- `body.latex`: the formula as printed, for display. When an image is attached, read it from the image: OCR often mangles an equation in `source.text` (lost `=`, fractions, subscripts). Anchors still quote `source.text` as it is, usually the "where ..." lines that define the symbols.
- `body.expression`: the right-hand side in mathjs syntax using only the declared symbols, numbers, `+ - * / ^`, parentheses and `sqrt exp log sin cos tan abs min max`. Never anything else: it is checked against an allow-list. Matrices can't be expressed: for a matrix equation, choose a scalar view the selection supports (one entry, one score) or leave this type to the router's other choices.
- `body.variables` (1–4): `{"symbol", "element_id", "min", "max", "default", "step"?, "unit"?}` with `min < max` and `default` between them; realistic ranges for the paper's setting (the defaults it reports, when it reports them).
- `body.plot`: `{"x": <symbol>}` for the variable whose effect is most instructive; omit if a plot means nothing.
