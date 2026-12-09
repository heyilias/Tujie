// Dev-only (board-preview.html): two of the eval's paper crops (eval/dataset) as the page under
// the board, each with a hand-made answer, as the agent would send it:
// - chart-overfitting: a figure tour (box anchors on the real chart, the caption quoted);
// - para-backprop: a flow from copied text (origin "clipboard"), its quotes lit line by line
//   from the crop's lines, the way the agent's OCR of a copied selection gives them boxes.
import type { GroundingResult, Source, Spec } from "@shared/contracts";
import type { Box } from "@shared/ipc/channels";
import { demoGrounding } from "../state/demo";
import { groundOnLines, inkLines, linesFromBoxes } from "./previewPages";

export interface EvalScene {
  /** The crop's file in eval/dataset. */
  image: string;
  spec: Spec;
  source: Source;
  grounding: GroundingResult[];
}

/** Where the crop lies on the simulated screen (physical px) and how big (physical px per crop px). */
export interface EvalPlacement {
  origin: [number, number];
  zoom: number;
}

const OVERFITTING_TEXT =
  "Training and validation loss\ntrain validation\n100\n75\n50\n25\n0\nLoss (×100)\n0 10 20 30 40 50\nEpoch\nFigure 4: Validation loss starts to rise after epoch 30 while training loss keeps\nfalling, a sign of overfitting (synthetic data).";
const CAPTION = ["Figure 4: Validation loss starts to rise after epoch 30 while training loss keeps", "falling, a sign of overfitting (synthetic data)."];

const BACKPROP_TEXT =
  "2.1 Training by backpropagation\nBackpropagation computes all gradients of a network in two passes. In the forward pass, each layer is\nevaluated in turn and its activations are cached. The loss is then computed by comparing the output with\nthe target. In the backward pass, the chain rule is applied layer by layer, starting from the loss: each layer\nreceives the gradient of the loss with respect to its output and turns it into gradients for its weights and its\ninputs. Finally, an optimizer such as SGD uses these gradients to update the weights.";

export const EVAL_SCENES = ["chart-overfitting", "para-backprop"] as const;
export type EvalName = (typeof EVAL_SCENES)[number];

export function evalScene(name: EvalName, image: HTMLImageElement, at: EvalPlacement): EvalScene {
  const { origin, zoom } = at;
  const phys = ([x1, y1, x2, y2]: Box): Box => [
    Math.round(origin[0] + x1 * zoom),
    Math.round(origin[1] + y1 * zoom),
    Math.round(origin[0] + x2 * zoom),
    Math.round(origin[1] + y2 * zoom),
  ];
  // A box anchor is in crop px, and the crop is the selection at physical resolution.
  const crop = (box: Box): Box => box.map((n) => Math.round(n * zoom)) as Box;
  const whole = phys([0, 0, image.naturalWidth, image.naturalHeight]);

  if (name === "chart-overfitting") {
    const source: Source = {
      source_id: "eval-chart-overfitting",
      origin: "ocr",
      text: OVERFITTING_TEXT,
      regions: [
        { id: "r1", kind: "figure", box: phys([0, 0, 640, 378]), text: OVERFITTING_TEXT.split("\nFigure 4")[0]!.replace(/\n/g, " ") },
        { id: "r2", kind: "text", box: phys([0, 378, 640, 460]), text: CAPTION.join("\n") },
      ],
      screen_rect: whole,
      document_id: "eval",
    } as Source;
    const spec = {
      version: 1,
      type: "figure",
      language: "en",
      title: "Validation loss turns up: overfitting",
      summary: "Both losses fall at first; after epoch 30 the validation loss rises while the training loss keeps falling, so the model has started to memorise the training set.",
      elements: [
        { id: "e1", label: "Two curves: train and validation", kind: "source", anchor: { box: crop([16, 46, 172, 70]) } },
        { id: "e2", label: "y: loss (×100)", kind: "source", anchor: { box: crop([20, 74, 90, 338]) } },
        { id: "e3", label: "Training loss keeps falling", kind: "source", anchor: { box: crop([300, 236, 572, 308]) } },
        { id: "e4", label: "Validation bottoms out at epoch 30, then rises", kind: "source", anchor: { box: crop([384, 178, 572, 232]) } },
        { id: "e5", label: "Stop here: the best model", kind: "source", anchor: { box: crop([372, 206, 410, 342]) } },
        { id: "e6", label: "Falling training loss alone is not progress: stop where validation turns", kind: "source", anchor: { quote: "Validation loss starts to rise after epoch 30 while training loss keeps falling" } },
      ],
      glossary: [{ en: "overfitting", zh: "过拟合" }],
      body: {
        region: "r1",
        figure_kind: "line_chart",
        callouts: [
          { element_id: "e1", role: "legend" },
          { element_id: "e2", role: "axis" },
          { element_id: "e3", role: "series" },
          { element_id: "e4", role: "trend" },
          { element_id: "e5", role: "region" },
        ],
        takeaway: "e6",
      },
    } as unknown as Spec;
    const caption = linesFromBoxes(CAPTION, inkLines(image, [0, 380, 640, 460]).map(phys));
    return { image: "chart-overfitting.png", spec, source, grounding: groundOnLines(spec, demoGrounding(spec, source), caption) };
  }

  const source: Source = {
    source_id: "eval-para-backprop",
    origin: "clipboard",
    text: BACKPROP_TEXT,
    regions: [{ id: "r1", kind: "text", box: whole, text: BACKPROP_TEXT }],
    screen_rect: whole,
    document_id: "eval",
  } as Source;
  const spec = {
    version: 1,
    type: "flow",
    language: "en",
    title: "Backpropagation in two passes",
    summary: "Forward to the loss, backward with the chain rule, then the optimizer steps the weights.",
    elements: [
      { id: "e1", label: "Forward pass", kind: "source", anchor: { quote: "In the forward pass, each layer is evaluated in turn" } },
      { id: "e2", label: "activations cached", kind: "source", anchor: { quote: "its activations are cached" } },
      { id: "e3", label: "Loss vs target", kind: "source", anchor: { quote: "The loss is then computed by comparing the output with the target" } },
      { id: "e4", label: "Backward pass", kind: "source", anchor: { quote: "the chain rule is applied layer by layer" } },
      { id: "e5", label: "gradients for every weight", kind: "source", anchor: { quote: "turns it into gradients for its weights and its inputs" } },
      { id: "e6", label: "Optimizer step", kind: "source", anchor: { quote: "an optimizer such as SGD uses these gradients to update the weights" } },
    ],
    glossary: [{ en: "chain rule", zh: "链式法则" }],
    body: {
      steps: ["e1", "e3", "e4", "e6"],
      edges: [
        { source: "e1", target: "e3", label_id: "e2" },
        { source: "e3", target: "e4" },
        { source: "e4", target: "e6", label_id: "e5" },
      ],
    },
  } as unknown as Spec;
  const lines = linesFromBoxes(BACKPROP_TEXT.split("\n"), inkLines(image).map(phys));
  return { image: "para-backprop.png", spec, source, grounding: groundOnLines(spec, demoGrounding(spec, source), lines) };
}
