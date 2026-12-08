# Visual: concept_map (v1)

Related concepts and how they connect.

- 4–12 node elements, one per concept, anchored to where the passage names it.
- Relation labels ("is part of", "produces") are elements too, anchored when the passage states the relation.
- `body.nodes`: node ids. `body.edges`: `{"source", "target", "relation_id"?}` between nodes. `body.center`: the central concept, if there is one.
- Only draw relations the passage states or clearly implies.
