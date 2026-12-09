# Visual: figure (v2)

A guided tour of a figure, chart or diagram, drawn over the figure itself: each part lights up on the real figure while the voice explains it, the way a TA walks you through a paper's figure in two minutes. Read the figure as the authors drew it; never describe what you cannot see.

Walk in this order (skip what the figure does not have):

1. **What is plotted:** the axes or the diagram's input and output ("y: validation loss", "x: training steps"). Quote axis titles from the labels when `source.text` has them.
2. **What is compared:** the series, bars, panels or blocks, each one callout ("blue: Transformer", "panel (b): ablation").
3. **The pattern:** the trend, the gap, the crossing point, the outlier: one callout, boxed on the part of the figure that shows it.
4. **The takeaway:** what the figure shows, in one line, as `body.takeaway`. Anchor it to the caption or the surrounding text if they state it; otherwise it is `kind: "added"` and must follow plainly from what is visible.

Rules:

- `body.region`: the figure region's id. `body.figure_kind`: `line_chart`, `bar_chart`, `scatter`, `heatmap`, `diagram`, `image` or `other`.
- `body.callouts` (1–7, the takeaway not included): `{"element_id", "role"}` in tour order; `role` is one of `axis`, `legend`, `series`, `panel`, `region`, `label`, `trend`, `other`.
- Each callout element anchors to the figure: a `quote` of one of its labels (as it appears in `source.text`), or a `box` around the part (pixels of the attached image, inside the figure's `box_in_image`). Make boxes tight around the part you mean, at least about 10 pixels on each side.
- OCR reads a chart sparsely: rotated axis titles, legend entries and small labels are often missing from `source.text` or misread. Quote a label only if those exact words are in `source.text`; for anything you can only see in the image, use a `box`.
- Numbers you read off a plot are approximate: say "about 0.4", and only for values the figure makes clear. Exact values come only from labels in `source.text`.
- Without an attached image, use quotes of the labels only, and keep to what the labels and the caption say.
