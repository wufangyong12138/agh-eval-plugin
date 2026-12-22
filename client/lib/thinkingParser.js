/**
 * Universal, model-agnostic parser for reasoning / chain-of-thought model outputs.
 *
 * Handles all common reasoning conventions across model families:
 *  - XML-style tags: <think>, <thinking>, <thought>, <reasoning>, <analysis>,
 *    <scratchpad>, <seed:think> (closed OR truncated/unclosed, single OR multiple)
 *  - Special-token delimiters: <|thought|>...<|/thought|>,
 *    <|begin_of_thought|>...<|end_of_thought|>, [THOUGHT]...[/THOUGHT], [THINK]...[/THINK]
 *  - OpenAI gpt-oss Harmony format:
 *    <|channel|>analysis<|message|>...<|end|><|start|>assistant<|channel|>final<|message|>...
 *  - Template-prefilled outputs where the prompt injected `<think>` and the model
 *    starts directly with reasoning followed by a standalone closing `</think>`
 *  - Plain-text `Thinking Process:` prefix with optional `Final Answer:` / `Answer:` split
 */

const THINKING_TAG_NAMES = [
  'think',
  'thinking',
  'thought',
  'reasoning',
  'analysis',
  'scratchpad',
  'seed:think',
];

const TAG_ALT = THINKING_TAG_NAMES.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');

// Paired delimiters: [openRegex, closeRegex]
const DELIMITER_SPECS = [
  // Standard XML-like paired tags (handles attributes & case-insensitivity)
  {
    open: new RegExp(`<(${TAG_ALT})(?:\\s[^>]*)?>`, 'i'),
    closeFor: (tag) => new RegExp(`<\\/${tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*>`, 'i'),
  },
  // <|begin_of_thought|> ... <|end_of_thought|>
  {
    open: /<\|begin_of_thought\|>/i,
    closeFor: () => /<\|end_of_thought\|>/i,
  },
  // <|thought|> ... <|/thought|>
  {
    open: /<\|thought\|>/i,
    closeFor: () => /<\|\/thought\|>/i,
  },
  // [THOUGHT] ... [/THOUGHT] and [THINK] ... [/THINK]
  {
    open: /\[(thought|think)\]/i,
    closeFor: (tag) => new RegExp(`\\[\\/${tag}\\]`, 'i'),
  },
];

const ORPHAN_CLOSE_RE = new RegExp(`<\\/(${TAG_ALT})\\s*>|<\\|end_of_thought\\|>|<\\|\\/thought\\|>|\\[\\/(?:thought|think)\\]`, 'i');

// OpenAI gpt-oss Harmony channel format
const HARMONY_ANALYSIS_RE = /<\|channel\|>analysis<\|message\|>([\s\S]*?)(?:<\|end\|>|<\|start\|>assistant<\|channel\|>final<\|message\|>|$)/i;
const HARMONY_FINAL_RE = /<\|channel\|>final<\|message\|>([\s\S]*?)(?:<\|return\|>|<\|end\|>|$)/i;

function normalizeInput(raw) {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'string') return raw;
  try {
    return JSON.stringify(raw, null, 2);
  } catch {
    return String(raw);
  }
}

function parseHarmony(raw) {
  if (!/<\|channel\|>(?:analysis|final)<\|message\|>/i.test(raw)) return null;
  const analysisMatch = HARMONY_ANALYSIS_RE.exec(raw);
  const finalMatch = HARMONY_FINAL_RE.exec(raw);
  const thinking = analysisMatch?.[1]?.trim() ?? '';
  const answer = finalMatch?.[1]?.trim() ?? '';
  const thinkingTruncated = Boolean(analysisMatch && !finalMatch && !/<\|end\|>/i.test(raw));
  const blocks = [];
  if (thinking) blocks.push({ type: 'thinking', text: thinking, truncated: thinkingTruncated });
  if (answer) blocks.push({ type: 'answer', text: answer });
  return {
    raw,
    hasThinking: Boolean(thinking || analysisMatch),
    thinking,
    thinkingTruncated,
    answer,
    blocks,
  };
}

function findNextOpen(text, fromIndex) {
  let best = null;
  const slice = text.slice(fromIndex);
  for (const spec of DELIMITER_SPECS) {
    const m = spec.open.exec(slice);
    if (m && (best === null || m.index < best.index)) {
      best = {
        index: fromIndex + m.index,
        length: m[0].length,
        tag: m[1] || '',
        spec,
      };
    }
  }
  return best;
}

export function parseModelOutput(input) {
  const raw = normalizeInput(input);
  if (!raw.trim()) {
    return {
      raw,
      hasThinking: false,
      thinking: '',
      thinkingTruncated: false,
      answer: '',
      blocks: [],
    };
  }

  // 1. OpenAI gpt-oss Harmony format
  const harmony = parseHarmony(raw);
  if (harmony) return harmony;

  // 2. Paired / unclosed delimiter scan
  const firstOpen = findNextOpen(raw, 0);
  if (firstOpen) {
    const blocks = [];
    const thinkingParts = [];
    const answerParts = [];
    let thinkingTruncated = false;
    let cursor = 0;

    while (cursor < raw.length) {
      const next = findNextOpen(raw, cursor);
      if (!next) {
        const tail = raw.slice(cursor).trim();
        if (tail) {
          blocks.push({ type: 'answer', text: tail });
          answerParts.push(tail);
        }
        break;
      }
      if (next.index > cursor) {
        const before = raw.slice(cursor, next.index).trim();
        if (before) {
          blocks.push({ type: 'answer', text: before });
          answerParts.push(before);
        }
      }
      const contentStart = next.index + next.length;
      const closeRe = next.spec.closeFor(next.tag);
      const closeMatch = closeRe.exec(raw.slice(contentStart));
      if (closeMatch) {
        const thoughtText = raw.slice(contentStart, contentStart + closeMatch.index).trim();
        if (thoughtText) {
          blocks.push({ type: 'thinking', text: thoughtText, truncated: false });
          thinkingParts.push(thoughtText);
        }
        cursor = contentStart + closeMatch.index + closeMatch[0].length;
      } else {
        const thoughtText = raw.slice(contentStart).trim();
        thinkingTruncated = true;
        blocks.push({ type: 'thinking', text: thoughtText, truncated: true });
        if (thoughtText) thinkingParts.push(thoughtText);
        cursor = raw.length;
      }
    }

    const thinking = thinkingParts.join('\n\n').trim();
    const answer = answerParts.join('\n\n').trim();
    return {
      raw,
      hasThinking: true,
      thinking,
      thinkingTruncated,
      answer,
      blocks,
    };
  }

  // 3. Template-prefilled leading closing tag (e.g. prompt ended with `<think>`, response has `...reasoning...\n</think>\nFinal answer`)
  const orphanClose = ORPHAN_CLOSE_RE.exec(raw);
  if (orphanClose) {
    const thinking = raw.slice(0, orphanClose.index).trim();
    const answer = raw.slice(orphanClose.index + orphanClose[0].length).trim();
    const blocks = [];
    if (thinking) blocks.push({ type: 'thinking', text: thinking, truncated: false });
    if (answer) blocks.push({ type: 'answer', text: answer });
    return {
      raw,
      hasThinking: true,
      thinking,
      thinkingTruncated: false,
      answer,
      blocks,
    };
  }

  // 4. Plain-text "Thinking Process:" prefix (mirrors backend stripThinkingBlocks)
  const plainMatch = /^\s*Thinking Process\s*:\s*/i.exec(raw);
  if (plainMatch) {
    const rest = raw.slice(plainMatch.index + plainMatch[0].length);
    const finalMarker = /(?:^|\r?\n)\s*(?:\*\*)?(?:Final Answer|Answer|最终答案|答案)(?:\*\*)?\s*[:：]\s*/i.exec(rest);
    if (finalMarker) {
      const thinking = rest.slice(0, finalMarker.index).trim();
      const answer = rest.slice(finalMarker.index + finalMarker[0].length).trim();
      const blocks = [];
      if (thinking) blocks.push({ type: 'thinking', text: thinking, truncated: false });
      if (answer) blocks.push({ type: 'answer', text: answer });
      return {
        raw,
        hasThinking: true,
        thinking,
        thinkingTruncated: false,
        answer,
        blocks,
      };
    }
    const thinking = rest.trim();
    return {
      raw,
      hasThinking: true,
      thinking,
      thinkingTruncated: true,
      answer: '',
      blocks: thinking ? [{ type: 'thinking', text: thinking, truncated: true }] : [],
    };
  }

  // 5. Standard non-reasoning output
  return {
    raw,
    hasThinking: false,
    thinking: '',
    thinkingTruncated: false,
    answer: raw.trim(),
    blocks: [{ type: 'answer', text: raw.trim() }],
  };
}

/** Convenience helper returning only the cleaned final output text. */
export function extractFinalAnswerText(input) {
  return parseModelOutput(input).answer;
}
