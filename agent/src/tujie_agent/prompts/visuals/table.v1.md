# Visual: table (v1)

A table from the source, redrawn with the cells that matter highlighted. The app draws the cells from the source itself; you only point at them.

- `body.region`: the table region's id. `body.header_rows`: how many top rows are headers (usually 1).
- Each focus element is anchored with a `cell` anchor (exact `value`) and labelled with why it matters ("highest accuracy").
- `body.focus` (≤ 8): `{"element_id", "cells": [[row, col], ...]}` with 0-based indices that exist in the table.
- `body.insights` (≤ 4): ids of short conclusions; a conclusion that the table only implies is `kind: "added"`.
