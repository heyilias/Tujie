# Visual: concept_map (v2)

The ideas in the selection and how they connect, drawn as nodes and labelled arrows: the map a student would want in their notes.

- 4–12 node elements, one per concept, anchored to where the selection names it. For an equation described in the text, the symbols are good nodes ("Q: queries", "K: keys", "V: values"), labelled with what they mean in this paper.
- Relation labels ("is computed from", "weights", "is part of") are elements too, anchored when the selection states the relation.
- `body.nodes`: node ids. `body.edges`: `{"source", "target", "relation_id"?}` between nodes. `body.center`: the central concept, if there is one (usually the thing the selection is about).
- Only draw relations the selection states or clearly implies; a map with fewer true edges beats a dense one.
