# Visual: formula (v1)

A formula with one slider per variable and a live plot, so the student can see how the result changes.

- One element per variable (its meaning, e.g. "mass"), anchored to where the passage names or writes it; one element for the result, set as `body.result_element_id`.
- `body.latex`: the formula as printed, for display.
- `body.expression`: the right-hand side in mathjs syntax using only the declared symbols, numbers, `+ - * / ^`, parentheses and `sqrt exp log sin cos tan abs min max`. Never anything else: it is checked against an allow-list.
- `body.variables` (1–4): `{"symbol", "element_id", "min", "max", "default", "step"?, "unit"?}` with `min < max` and `default` between them; choose realistic ranges.
- `body.plot`: `{"x": <symbol>}` for the variable whose effect is most instructive; omit if a plot means nothing.
