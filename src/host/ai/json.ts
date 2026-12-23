/** Tolerant JSON parsing and normalization for model output. */

export function parseJsonLoose(text: any) {
  let s = String(text ?? '').trim();
  s = s
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  try {
    return JSON.parse(s);
  } catch {}
  const first = s.indexOf('{');
  const last = s.lastIndexOf('}');
  if (first >= 0 && last > first) {
    let body = s.slice(first, last + 1);
    try {
      return JSON.parse(body);
    } catch {}
    body = body.replace(/,\s*([}\]])/g, '$1');
    try {
      return JSON.parse(body);
    } catch {}
  }
  const f2 = s.indexOf('[');
  const l2 = s.lastIndexOf(']');
  if (f2 >= 0 && l2 > f2) {
    let body = s.slice(f2, l2 + 1);
    try {
      return JSON.parse(body);
    } catch {}
    body = body.replace(/,\s*([}\]])/g, '$1');
    try {
      return JSON.parse(body);
    } catch {}
  }
  return null;
}

export function normalizeNotes(raw: any) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const arr = (x: any) => (Array.isArray(x) ? x : []);
  const num = (x: any) => (Number.isFinite(Number(x)) ? Number(x) : 0);
  const str = (x: any) => String(x ?? '').trim();
  /** Keep only plain-object elements so LLM output such as [null] cannot throw mid-normalization. */
  const objs = (x: any) => arr(x).filter((v: any) => v && typeof v === 'object' && !Array.isArray(v));
  const out = {
    title: str(raw.title).slice(0, 80),
    overview: str(raw.overview),
    chapters: objs(raw.chapters)
      .map((c: any) => ({
        start: num(c.start),
        title: str(c.title).slice(0, 60),
        summary: str(c.summary),
        points: objs(c.points).map((p: any) => ({
          title: str(p.title).slice(0, 80),
          detail: str(p.detail),
          evidence: objs(p.evidence).map((e: any) => ({ t: num(e.t), quote: str(e.quote).slice(0, 120) })),
        })),
      }))
      .filter((c: any) => c.title || c.points.length),
    concepts: objs(raw.concepts)
      .map((c: any) => ({ term: str(c.term).slice(0, 60), meaning: str(c.meaning), t: num(c.t) }))
      .filter((c: any) => c.term),
    formulas: objs(raw.formulas)
      .map((f: any) => ({ name: str(f.name).slice(0, 80), value: str(f.value), note: str(f.note), t: num(f.t) }))
      .filter((f: any) => f.name || f.value),
    tips: arr(raw.tips).map(str).filter(Boolean),
    takeaways: arr(raw.takeaways).map(str).filter(Boolean),
  };
  return out.chapters.length || out.title || out.overview ? out : null;
}
