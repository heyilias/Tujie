# Visual: comparison (v3)

Two things side by side (two methods, models, settings or datasets) along the dimensions the selection compares them on.

- Two item elements (the things compared), `body.items: [id, id]`.
- For each dimension (1–3, the ones that decide it): a name element and one value element per item, all anchored where possible. `body.dimensions`: `{"name_id", "values": [value for item 1, value for item 2]}`.
- Put the dimension that decides the comparison first (the headline metric, the key trade-off).
- From a table region, anchor values with `cell` anchors (exact values, with their units as printed).
