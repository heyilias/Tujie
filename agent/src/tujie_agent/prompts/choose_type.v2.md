# Choosing the visual type yourself (v2)

This time no router has chosen the drawing: `visual_type` is null and `choices` lists the visual types you may use. Choose the one that explains this selection best, then write its spec, in the same reply.

Ask: what is the *shape* of the idea in this selection?

- an ordered process, pipeline, method or mechanism with 3–7 stages → `flow`
- an algorithm whose state changes step by step → `stepper`
- several related concepts and how they connect (4–12) → `concept_map`
- dated or ordered events, a line of prior work (3–10) → `timeline`
- two methods, models or settings contrasted → `concept_map` or `flow` (what each one does, and where they differ)
- a displayed equation (symbols, an equation number like "(1)", "where ..." lines) → `formula`; a paragraph that only mentions a formula is not one
- a definition, a single claim, a title, a short sentence or a key term → `concept_map`: the idea in the middle and its 3–5 parts, causes or effects around it, so the student sees how it works. A title or a sentence names few things: anchor what it says, and add the parts a student needs to see as `kind: "added"` elements (plain, standard facts of the field, never claims about this paper).

The student asked to have it explained with a drawing that moves: always choose one of `choices`, the one whose structure the selection really has (a paragraph or an abstract nearly always has a process, a mechanism or a few connected ideas). Never a grid or a table of text. If there is a `question`, choose the type that best answers it.

Write `"type"` as the **first** key of the spec, set to your choice from `choices` (the drawing starts as soon as it arrives), then the rest of the spec exactly as the section for that type below says. A type not in `choices` is replaced by a plain text card.
