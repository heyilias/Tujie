# Visual: figure (v3)

A guided tour of a figure, chart or diagram, drawn over the figure itself: each part lights up on the real figure while the voice explains it, the way a TA walks you through a paper's figure in two minutes. Read the figure as the authors drew it; never describe what you cannot see.

Walk in this order (skip what the figure does not have):

1. **What is plotted:** the axes or the diagram's input and output ("y: validation loss", "x: training steps"). Quote axis titles from the labels when `source.text` has them.
2. **What is compared:** the series, bars, panels or blocks, each one callout ("blue: Transformer", "panel (b): ablation").
3. **The pattern:** the trend, the gap, the crossing point, the outlier: one callout, boxed on the part of the figure that shows it.
4. **The takeaway:** what the figure shows, in one line, as `body.takeaway`. Anchor it to the caption or the surrounding text if they state it; otherwise it is `kind: "added"` and must follow plainly from what is visible.

Rules:

- `body.region`: the figure region's id. `body.figure_kind`: `line_chart`, `bar_chart`, `scatter`, `heatmap`, `diagram`, `image`, `table` or `other`.
- `body.callouts` (2–5, a table up to 6; the takeaway not included): `{"element_id", "role"}` (a table's column callout also `"marks"`) in tour order; `role` is one of `axis`, `legend`, `series`, `panel`, `region`, `label`, `trend`, `other`.
- Each callout element anchors to the figure: a `quote` of one of its labels (as it appears in `source.text`), or a `box` around the part (pixels of the attached image, inside the figure's `box_in_image`). Make boxes tight around the part you mean, at least about 10 pixels on each side.
- OCR reads a chart sparsely: rotated axis titles, legend entries and small labels are often missing from `source.text` or misread. Quote a label only if those exact words are in `source.text`; for anything you can only see in the image, use a `box`.
- Numbers you read off a plot are approximate: say "about 0.4", and only for values the figure makes clear. Exact values come only from labels in `source.text`.
- Without an attached image, use quotes of the labels only, and keep to what the labels and the caption say.

## A table (`figure_kind: "table"`)

A screenshot of a table is toured on the table itself. Read every cell from the attached image: OCR mangles math (`O(n²·d)`, `O(log_k(n))`) and drops cells, so `source.text` is not the table. Walk it like a lecturer, so the student sees the pattern, not a list of cells:

1. **What is compared:** the rows (the methods, models, layer types), one callout boxed on the row labels' column ("4 layer types").
2. **Each column that matters, one callout each** (2–4), boxed on the whole column, header included. The note says what the column measures and which way is better ("steps in sequence: fewer = more parallel"). Grade that column's cells in the callout's own `marks` (inside the callout object, never at the body's top level: `{"element_id": "e3", "role": "other", "marks": [{"box": [410, 48, 455, 64], "grade": "good"}, ...]}`): one `{"box", "grade"}` per body cell (the cell's tight box, header excluded), `good` for the best on that measure, `bad` for the worst, `mid` between. Ties share a grade. Grade by the column's own measure (for a cost or a complexity, lower is better; for accuracy, higher).
3. **The winner, and its price:** one callout boxed on the row that wins most columns, its note in plain words ("any two words connect in one step"), then, if it loses a column, one callout on that cell ("the price: grows with n²").
4. **The takeaway:** the trade-off the table shows, in one line.

Each callout's `say` explains the column in everyday terms, with a concrete reading of the symbols (n = the sentence's length, d = the vector size): what O(1) or O(n) means for a 1,000-word sentence. Callout boxes are `box` anchors; `marks` boxes are in the same pixels of the attached image.
