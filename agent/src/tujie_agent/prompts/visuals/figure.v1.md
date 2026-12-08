# Visual: figure (v1)

A guided tour of a figure, chart or diagram, drawn over the figure itself.

- `body.region`: the figure region's id. `body.figure_kind`: `line_chart`, `bar_chart`, `scatter`, `heatmap`, `diagram`, `image` or `other`.
- `body.callouts` (1–7): `{"element_id", "role"}` in the order to explain them: axes first, then the series or panels, then the pattern. `role`: `axis`, `legend`, `series`, `panel`, `region`, `label`, `trend` or `other`.
- Each callout element is anchored with a `quote` of one of the figure's labels in `source.text`, or with a `box` `[x1, y1, x2, y2]` in pixels of the attached image around that part (only when an image is attached).
- `body.takeaway`: the id of one element saying what the figure shows; `kind: "added"` unless the caption or text states it.
