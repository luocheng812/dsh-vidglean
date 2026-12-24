/** Shared text helpers for search and RAG: CJK bigram tokenizer, stopwords, token sets. */

/** Chinese stopwords (multi-character question words/function words plus common particles). */
export const STOPWORDS_ZH = new Set([
  // 多字疑问/指代/虚词
  '为什么',
  '怎么样',
  '怎么办',
  '什么时候',
  '什么',
  '怎么',
  '如何',
  '怎样',
  '请问',
  '是否',
  '有没有',
  '是不是',
  '能不能',
  '要不要',
  '多少',
  '哪些',
  '哪个',
  '哪里',
  '我们',
  '你们',
  '他们',
  '她们',
  '它们',
  '自己',
  '大家',
  '这个',
  '那个',
  '这些',
  '那些',
  '这里',
  '那里',
  '一个',
  '一些',
  '一下',
  '一种',
  '以及',
  '或者',
  '但是',
  '因为',
  '所以',
  '如果',
  '虽然',
  '然后',
  '就是',
  '还是',
  '只是',
  '不过',
  '已经',
  '正在',
  '关于',
  '对于',
  '通过',
  '根据',
  '由于',
  '其中',
  '另外',
  '此外',
  '比如',
  '例如',
  '的话',
  '来说',
  '来看',
  '来讲',
  '而言',
  '之中',
  '之后',
  '之前',
  '之间',
  '时候',
  '现在',
  '可以',
  '能够',
  // 单字虚词/代词/系词
  '的',
  '了',
  '吗',
  '呢',
  '啊',
  '吧',
  '呀',
  '嘛',
  '哦',
  '着',
  '过',
  '是',
  '就',
  '都',
  '而',
  '及',
  '与',
  '和',
  '或',
  '把',
  '被',
  '让',
  '给',
  '对',
  '从',
  '到',
  '还',
  '也',
  '很',
  '更',
  '最',
  '太',
  '又',
  '再',
  '已',
  '将',
  '之',
  '其',
  '以',
  '于',
  '为',
  '在',
  '有',
  '没',
  '这',
  '那',
  '哪',
  '谁',
  '啥',
  '么',
  '我',
  '你',
  '他',
  '她',
  '它',
  '请',
]);

/** English stopwords (lowercase, whole-word match). */
export const STOPWORDS_EN = new Set([
  'a',
  'an',
  'the',
  'and',
  'or',
  'but',
  'if',
  'then',
  'else',
  'of',
  'to',
  'in',
  'on',
  'at',
  'by',
  'for',
  'with',
  'from',
  'as',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'being',
  'am',
  'do',
  'does',
  'did',
  'done',
  'have',
  'has',
  'had',
  'i',
  'me',
  'my',
  'mine',
  'you',
  'your',
  'yours',
  'we',
  'our',
  'ours',
  'they',
  'them',
  'their',
  'he',
  'him',
  'his',
  'she',
  'her',
  'hers',
  'it',
  'its',
  'this',
  'that',
  'these',
  'those',
  'there',
  'here',
  'what',
  'which',
  'who',
  'whom',
  'whose',
  'when',
  'where',
  'why',
  'how',
  'can',
  'could',
  'should',
  'would',
  'will',
  'shall',
  'may',
  'might',
  'must',
  'not',
  'no',
  'yes',
  'so',
  'than',
  'too',
  'very',
  'just',
  'also',
  'about',
  'into',
  'over',
  'under',
  'between',
  'through',
  'during',
  'before',
  'after',
  'above',
  'below',
  'up',
  'down',
  'out',
  'off',
  'again',
  'more',
  'most',
  'some',
  'any',
  'all',
  'both',
  'each',
  'few',
  'other',
  'such',
  'only',
  'own',
  'same',
]);

/** Union of the Chinese and English stopword lists. */
export const STOPWORDS = new Set([...STOPWORDS_ZH, ...STOPWORDS_EN]);

/** Runs of Latin letters/digits/underscore, or runs of CJK characters. */
const TOKEN_RUN = /[a-z0-9_]+|[\u3400-\u4dbf\u4e00-\u9fff]+/g;

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Multi-character stopwords (为什么/如何/这个/什么…) are removed as whole words, longest first.
 */
const ZH_MULTI_STOP_RE = new RegExp(
  [...STOPWORDS_ZH]
    .filter((w: string) => w.length > 1)
    .sort((a: string, b: string) => b.length - a.length)
    .map(escapeRe)
    .join('|'),
  'g'
);

/** Single characters that are stopwords when they stand alone as a one-character query. */
const ZH_SINGLE_STANDALONE = new Set([...STOPWORDS_ZH].filter((w: string) => w.length === 1));

/** Pure particles: a bigram that merely straddles one (「效的」「的方」) carries no content. */
const ZH_PARTICLES = new Set(['的', '了', '吗', '呢', '啊', '吧', '呀', '嘛', '哦', '着', '过', '地', '得', '之', '乎', '啦', '哇', '嗯']);

/** Push all adjacent character bigrams of a content piece. */
function pushBigrams(s: string, out: string[]) {
  for (let i = 0; i + 1 < s.length; i++) out.push(s.slice(i, i + 2));
}

/**
 * Push query bigrams for one content piece. Prefer bigrams made only of content characters, so
 * 「什么是矩阵」 → 「矩阵」 and 「有效的方法」 → 「方法」; particle-straddling bigrams are dropped
 * first; if nothing pure remains (「有效」「在线」「了解」 are real words), keep the raw bigrams.
 * @param {string} piece
 * @param {string[]} out
 */
function pushQueryBigrams(piece: string, out: string[]) {
  const raw: string[] = [];
  pushBigrams(piece, raw);
  const pure: string[] = [];
  for (const g of raw) {
    if (ZH_PARTICLES.has(g.charAt(0)) || ZH_PARTICLES.has(g.charAt(1))) continue;
    pure.push(g);
  }
  const strong: string[] = [];
  for (const g of pure) {
    if (ZH_SINGLE_STANDALONE.has(g.charAt(0)) || ZH_SINGLE_STANDALONE.has(g.charAt(1))) continue;
    strong.push(g);
  }
  for (const g of strong.length ? strong : pure.length ? pure : raw) out.push(g);
}

/**
 * Query tokenizer: lowercase English by word (single letters kept unless stopwords); Chinese by
 * content bigram (single char for a one-character piece); stopwords dropped. 「如何学习」 → 「学习」,
 * 「什么是矩阵」 → 「矩阵」, 「有效的方法」 → 「方法」.
 * @param {string} text
 * @returns {string[]}
 */
export function tokenize(text: unknown) {
  const s = String(text ?? '').toLowerCase();
  const out: string[] = [];
  for (const m of s.matchAll(TOKEN_RUN)) {
    const run = m[0];
    if (/^[a-z0-9_]+$/.test(run)) {
      if (STOPWORDS_EN.has(run)) continue;
      out.push(run);
    } else {
      for (const piece of run.replace(ZH_MULTI_STOP_RE, ' ').split(' ')) {
        if (!piece) continue;
        if (piece.length === 1) {
          if (!ZH_SINGLE_STANDALONE.has(piece)) out.push(piece);
          continue;
        }
        pushQueryBigrams(piece, out);
      }
    }
  }
  return out;
}

/**
 * Index-side tokenizer: all CJK bigrams of the document (after removing multi-char stopwords),
 * the same bigrams with particles stripped (so 「有效的方法」 is found by query 「有效方法」), and
 * CJK unigrams (so 「熵」 finds 「熵增」).
 * @param {string} text
 * @returns {string[]}
 */
export function tokenizeIndex(text: unknown) {
  const s = String(text ?? '').toLowerCase();
  const out: string[] = [];
  for (const m of s.matchAll(TOKEN_RUN)) {
    const run = m[0];
    if (/^[a-z0-9_]+$/.test(run)) {
      if (STOPWORDS_EN.has(run)) continue;
      out.push(run);
    } else {
      for (const seg of run.replace(ZH_MULTI_STOP_RE, ' ').split(' ')) {
        if (!seg) continue;
        pushBigrams(seg, out);
        // 同一段文本去掉粒子后再取 bigram：让文档「有效的方法」也能被查询「有效方法」命中。
        const content = seg.replace(/[的了吗呢啊吧呀嘛哦着过地得之乎啦哇嗯]/g, '');
        if (content.length > 1) pushBigrams(content, out);
        for (const ch of seg) out.push(ch);
      }
    }
  }
  return out;
}
