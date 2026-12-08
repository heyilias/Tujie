// LaTeX → HTML with KaTeX. Pure (string in, string out), so the Formula renderer stays pure.
// KaTeX's own escaping applies; `trust: false` blocks \href, \url, \htmlClass and the like,
// so model-written LaTeX cannot inject links or attributes. The stylesheet and fonts are loaded
// once in main.tsx.
import katex from "katex";

/** The rendered formula, or null if there is no LaTeX or KaTeX cannot parse it (show the plain expression then). */
export function renderLatex(latex: string | null | undefined): string | null {
  if (!latex?.trim()) return null;
  try {
    return katex.renderToString(latex, {
      displayMode: true,
      throwOnError: true,
      trust: false,
      strict: "ignore",
      maxSize: 10,
      maxExpand: 200,
      output: "htmlAndMathml",
    });
  } catch {
    return null;
  }
}
