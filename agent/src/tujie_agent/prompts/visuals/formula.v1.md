# Visual: formula (v1)

A formula with one slider per variable and a live plot, so the student can see how the result changes.

- One element per variable (its meaning, e.g. "mass"), anchored to where the passage names or writes it; one element for the result, set as `body.result_element_id`.
- `body.latex`: the formula as printed, for display.
- `body.expression`: the right-hand side in mathjs syntax using only the declared symbols, numbers, `+ - * / ^`, parentheses and `sqrt exp log sin cos tan abs min max`. Never anything else: it is checked against an allow-list.
- `body.variables` (1–4): `{"symbol", "element_id", "min", "max", "default", "step"?, "unit"?}` with `min < max` and `default` between them; choose realistic ranges.
- `body.plot`: `{"x": <symbol>}` for the variable whose effect is most instructive; omit if a plot means nothing.
- Keep every operation of the printed formula: never drop a softmax, a log, an exponent or a normalisation to make it simpler (a softmax is computed as one weight, `exp(a) / (exp(a) + ...)`). The student must recognise the formula in the expression.
- A formula over vectors, matrices or sums (softmax, a transpose, Σ, an expectation, KL divergence) cannot be computed as written: model one representative number of it, with scalar symbols. Attention: one query-key score `s` against `n` others, weight `exp(s / sqrt(d)) / (exp(s / sqrt(d)) + n - 1)`. KL between two coin flips: `p * log(p / q) + (1 - p) * log((1 - p) / (1 - q))`. Say in the result element's label what the number stands for.
- Every symbol in `body.expression` is a declared variable; a quantity that is not one of the 1–4 sliders is written as a number (epsilon as `1e-8`).
