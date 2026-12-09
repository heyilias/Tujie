// Dev-only (board-preview.html): scripts with a lesson and one motion per spoken line for some of
// the fixtures, so every motion can be seen and scrubbed before the narrator sends them. The
// fixture files stay as they are; these are laid over them here. Each scene's narration is
// simulated (no audio): one "say" clip per line, lengths from the text and word marks spread
// over it, so the board runs on a voice clock exactly as in the app. The lesson is shown, not
// said (as from the narrator today), on the steady clock.
import type { Lesson, ScriptSegment, StreamEvent } from "@shared/contracts";

interface MotionScript {
  lesson: Lesson;
  segments: Omit<ScriptSegment, "read">[];
}

export const MOTION_SCRIPTS: Record<string, MotionScript> = {
  // The narrator's own output for this paragraph (hook, analogy and the order of its cues),
  // its cues laid on the preview's drawing of it (steps e1, e3, e4, e6).
  "eval:para-backprop": {
    lesson: {
      hook: "The network guesses, measures its mistake, then nudges every weight to guess better.",
      analogy: "Like a baker tasting a cake, tracing which ingredient caused the flaw, and adjusting each amount.",
    },
    segments: [
      { element_id: "e1", say: "First the forward pass: each layer runs in turn and keeps its activations.", note: "forward, keep activations", motion: { action: "show", targets: ["e1"] } },
      { element_id: "e3", say: "The output is compared with the target, and that gap is the loss.", note: "the mistake, measured", motion: { action: "flow", targets: ["e1", "e3"] } },
      { element_id: "e4", say: "The error then flows backwards, layer by layer, by the chain rule.", note: "back by the chain rule", motion: { action: "flow", targets: ["e3", "e4"] } },
      { element_id: "e6", say: "Those gradients become the optimizer's step for every weight.", note: "gradients become steps", motion: { action: "transform", targets: ["e4", "e6"] } },
      { element_id: "e6", say: "And the weights move a little, so the next guess is better.", note: "a better guess", motion: { action: "flow", targets: ["e4", "e6"] } },
    ],
  },
  "flow_attention.json": {
    lesson: { hook: "注意力：先比相似度，再按相似度加权取值", analogy: "像在图书馆按关键词找书，越相关的书读得越多" },
    segments: [
      { element_id: "e1", say: "先拿查询和每个键比一比，看它们有多相似。", note: "查询和键比相似", motion: { action: "show", targets: ["e1"] } },
      { element_id: "e2", say: "相似度除以根号 d k，数值就不会大到失控。", note: "除以 √d_k 防止过大", motion: { action: "flow", targets: ["e1", "e2"] } },
      { element_id: "e3", say: "softmax 把这些分数变成加起来等于一的权重。", note: "分数变成权重", motion: { action: "focus", targets: ["e3"] } },
      { element_id: "e4", say: "最后按权重把值混合起来，就是注意力的输出。", note: "按权重混合 V", motion: { action: "callout", targets: ["e4"], label: "按权重混合 V" } },
      { element_id: "e4", say: "权重决定了输出里每个值占多少。", note: "权重就是配方", motion: { action: "transform", targets: ["e3", "e4"] } },
    ],
  },
  "flow_tcp_handshake.json": {
    lesson: { hook: "Both sides prove they can send and receive before any data moves", analogy: "Like knocking, hearing come in, and stepping through" },
    segments: [
      { element_id: "e1", say: "The client opens by sending a SYN.", note: "SYN: may I connect?", motion: { action: "show", targets: ["e1"] } },
      { element_id: "e2", say: "The server answers with SYN-ACK: heard you, can you hear me?", note: "heard you", motion: { action: "flow", targets: ["e1", "e2"] } },
      { element_id: "e3", say: "The client's ACK closes the loop, and data can flow.", note: "loop closed", motion: { action: "flow", targets: ["e2", "e3"] } },
      { element_id: "e4", say: "Three messages, so each side knows the other hears it.", note: "three messages", motion: { action: "callout", targets: ["e3"], label: "both sides confirmed" } },
      { element_id: "e1", say: "The first and last messages both come from the client.", note: "client opens and closes", motion: { action: "compare", targets: ["e1", "e3"], label: "both from the client" } },
    ],
  },
  "formula_kinetic_energy.json": {
    lesson: { hook: "动能跟着速度的平方涨", analogy: "车速翻倍，撞击的能量变成四倍" },
    segments: [
      { element_id: "e1", say: "m 是质量，物体越重，动能越大，但只是成正比。", note: "质量：越重越大", motion: { action: "callout", targets: ["e1"], label: "质量：成正比" } },
      { element_id: "e2", say: "v 是速度，它被平方了，所以影响最大。", note: "速度：平方项", motion: { action: "callout", targets: ["e2"], label: "速度：平方，影响最大" } },
      { element_id: "e3", say: "把数代进去，两千克、每秒三米，动能是九焦耳。", note: "代入得 9 焦耳", motion: { action: "count", targets: ["e3"] } },
      { element_id: "e3", say: "画出来是一条抛物线，速度越快，曲线越陡。", note: "抛物线越来越陡", motion: { action: "trace", targets: ["e3"] } },
    ],
  },
  "comparison_tcp_udp.json": {
    lesson: { hook: "TCP 用速度换可靠，UDP 用可靠换速度", analogy: "挂号信对比明信片：一个签收，一个寄出就算" },
    segments: [
      { element_id: "e3", say: "先看连接：TCP 要先握手，UDP 直接就发。", note: "要不要先握手", motion: { action: "compare", targets: ["e4", "e5"], label: "握手 vs 直接发" } },
      { element_id: "e6", say: "再看可靠性：TCP 丢了会重发，UDP 不管。", note: "丢了重不重发", motion: { action: "compare", targets: ["e7", "e8"], label: "会重发 vs 不管" } },
      { element_id: "e9", say: "所以 UDP 更快，适合直播和语音。", note: "UDP 更快", motion: { action: "focus", targets: ["e11"] } },
      { element_id: "e1", say: "要可靠就选 TCP。", note: "可靠选 TCP", motion: { action: "callout", targets: ["e1"], label: "要可靠：TCP" } },
    ],
  },
  "figure_loss_curve.json": {
    lesson: { hook: "The Transformer reaches a lower loss in fewer steps", analogy: "Like a student who learns faster and also ends with a better score" },
    segments: [
      { element_id: "e3", say: "Follow the Transformer's curve: it falls fast and keeps going down.", note: "falls fast", motion: { action: "trace", targets: ["e3"] } },
      { element_id: "e4", say: "The LSTM's curve drops more slowly and levels off higher.", note: "levels off higher", motion: { action: "trace", targets: ["e4"] } },
      { element_id: "e5", say: "The gap opens early, in the first few thousand steps.", note: "gap opens early", motion: { action: "callout", targets: ["e5"], label: "the gap opens early" } },
      { element_id: "e6", say: "So: lower loss, in fewer steps.", note: "lower loss, fewer steps", motion: { action: "focus", targets: ["e6"] } },
    ],
  },
  "table_results.json": {
    lesson: { hook: "Bigger models were not always more accurate", analogy: "Like a heavier backpack that does not make you walk faster" },
    segments: [
      { element_id: "e1", say: "The most accurate model reaches the top score.", note: "highest accuracy", motion: { action: "count", targets: ["e1"] } },
      { element_id: "e2", say: "And here is the lowest accuracy.", note: "lowest accuracy", motion: { action: "focus", targets: ["e2"] } },
      { element_id: "e3", say: "This one is the smallest model of them all.", note: "smallest", motion: { action: "callout", targets: ["e3"], label: "the smallest model" } },
      { element_id: "e4", say: "So more parameters did not always mean higher accuracy.", note: "size is not everything", motion: { action: "compare", targets: ["e1", "e3"], label: "size is not accuracy" } },
    ],
  },
};

const CJK = /[一-鿿]/;

/** About how long a voice takes to say `text` (ms). */
export function spokenMs(text: string): number {
  const chars = [...text];
  const cjk = chars.filter((c) => CJK.test(c)).length;
  const ms = cjk * 215 + (chars.length - cjk) * 62;
  return Math.max(2200, Math.round(ms + 500));
}

/** Word marks spread evenly over a clip (a word every few hundred ms). */
function marksFor(text: string, durationMs: number): { ms: number; start: number; end: number }[] {
  const words = [...text.matchAll(CJK.test(text) ? /[一-鿿]{1,2}|[A-Za-z0-9]+/g : /\S+/g)];
  const step = (durationMs - 300) / Math.max(1, words.length);
  return words.map((m, i) => ({ ms: Math.round(150 + i * step), start: m.index ?? 0, end: (m.index ?? 0) + m[0].length }));
}

/** The script and simulated voice events for a fixture with a motion script (else none). */
export function motionEvents(fixture: string, requestId: string, language: "zh" | "en"): StreamEvent[] {
  const script = MOTION_SCRIPTS[fixture];
  if (!script) return [];
  const segments: ScriptSegment[] = script.segments.map((s) => ({ ...s, read: "" }));
  const events: StreamEvent[] = [{ event: "script", request_id: requestId, language, segments, lesson: script.lesson }];
  // The lesson is shown, not said: the voice starts with the first line (a little after the
  // drawing, as live, so the intro has its moment).
  for (const s of segments) {
    const ms = spokenMs(s.say);
    events.push({ event: "audio", request_id: requestId, element_id: s.element_id, url: "sim", duration_ms: ms, part: "say", marks: marksFor(s.say, ms) });
  }
  return events;
}
