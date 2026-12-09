# Visual: table (v3)

A results table, redrawn with the cells that tell the story highlighted. The app draws the cells from the source itself; you only point at them, in the order a lecturer would: first *what is measured*, then *who wins*, then *by how much*, then *what it means*.

- `body.region`: the table region's id. `body.header_rows`: how many top rows are headers (usually 1).
- Focus elements (2–5) are anchored with a `cell` anchor (exact `value`) and labelled with why the cell matters ("best BLEU", "baseline", "ablation: −1.3"). Start with a header cell that names the metric, so the student knows what the numbers are.
- `body.focus`: `{"element_id", "cells": [[row, col], ...]}` with 0-based indices that exist in the table. Several cells can share one focus (a whole row for a method).
- `body.insights` (≤ 2): ids of short conclusions. A conclusion the table states (a caption, a bolded best) is anchored; a difference you compute or a conclusion it only implies is `kind: "added"` and says so ("+2.0 over the best baseline"). Never claim significance the paper does not claim.
