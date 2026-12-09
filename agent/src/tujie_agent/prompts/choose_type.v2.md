# Choosing the visual type yourself (v2)

This time no router has chosen the drawing: `visual_type` is null and `choices` lists the visual types you may use. Choose the one that explains this selection best, then write its spec, in the same reply.

Ask: what is the *shape* of the idea in this selection?

- an ordered process, pipeline, method or mechanism with 3–7 stages → `flow`
- an algorithm whose state changes step by step → `stepper`
- several related concepts and how they connect (4–12) → `concept_map`
- dated or ordered events, a line of prior work (3–10) → `timeline`
- two methods, models or settings contrasted → `comparison`
- a formula written in the text with numeric variables → `formula`
- a chart, plot or diagram (when `figure` is a choice) → `figure`
- a definition, a claim and its argument, a social-media post, or anything else → `text_card`

Prefer the most visual type the selection really supports; choose `text_card` rather than forcing a structure that is not there. If there is a `question`, choose the type that best answers it.

Write `"type"` as the **first** key of the spec, set to your choice from `choices` (the drawing starts as soon as it arrives), then the rest of the spec exactly as the section for that type below says. A type not in `choices` is replaced by `text_card`.
