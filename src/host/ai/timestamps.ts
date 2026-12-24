/** Timestamp repair: snap model-produced timestamps/quotes back to transcript segments. */
import type { NoteEvidence, Notes, Transcript, TranscriptSegment } from '../shared/types.ts';
/* ------------------------------ timestamp repair ------------------------------ */
function _norm(s: unknown): string {
  return String(s ?? '')
    .toLowerCase()
    .replace(/[\s，。,.!?！？、；;：:（）()[\]「」『』"'“”‘’—-]/g, '');
}
function _bigrams(s: string): Map<string, number> {
  const out = new Map<string, number>();
  for (let i = 0; i < s.length - 1; i++) {
    const g = s.slice(i, i + 2);
    out.set(g, (out.get(g) || 0) + 1);
  }
  return out;
}
function _contain(a: Map<string, number>, b: Map<string, number>): number {
  // a / b are bigram Maps: check their size (not length) so an empty map scores 0 and a full match scores 1.
  if (!a.size || !b.size) return 0;
  let hit = 0;
  for (const [g, n] of a) {
    if (b.has(g)) hit += Math.min(n, b.get(g) ?? 0);
  }
  // Dice coefficient over the (unique) bigram sets: 2*|A∩B|/(|A|+|B|), with multiset overlap in hit.
  return (2 * hit) / (a.size + b.size);
}
/** Find the transcript segment that best matches a piece of text. */
export function snapToTranscript(text: unknown, segments: readonly TranscriptSegment[] | null | undefined): { t: number; score: number } | null {
  const target = _norm(text);
  if (!target || !segments?.length) return null;
  const grams = _bigrams(target);
  let best: { t: number; score: number } | null = null;
  for (const s of segments) {
    const score = _contain(grams, _bigrams(_norm(s.text)));
    if (!best || score > best.score) best = { t: Number(s.start) || 0, score };
  }
  return best;
}
/** Models sometimes turn mm:ss into an integer like 315 (for 03:15); also clamp to duration. */
function _fixTime(t: unknown, duration: unknown): number {
  let n = Number(t) || 0;
  const d = Number(duration) || 0;
  if (n > d && n < 600) {
    const mm = Math.floor(n / 100);
    const ss = n % 100;
    if (ss < 60) {
      const v = mm * 60 + ss;
      if (!d || v <= d + 2) n = v;
    }
  }
  if (d) n = Math.min(n, Math.max(0, d - 1));
  return Math.max(0, Math.round(n));
}
export function repairNotesTimestamps(notes: Notes | null | undefined, transcript: Transcript | null | undefined): Notes | null | undefined {
  if (!notes) return notes;
  const segs = transcript?.segments || [];
  const d = Number(transcript?.duration) || 0;
  const fixEv = (e: NoteEvidence): NoteEvidence => {
    const snap = segs.length ? snapToTranscript(e.quote, segs) : null;
    let t = _fixTime(e.t, d);
    if (snap && snap.score >= 0.38) t = Math.round(snap.t);
    return { ...e, t };
  };
  for (const c of notes.chapters || []) {
    for (const p of c.points || []) p.evidence = (p.evidence || []).map(fixEv).sort((a, b) => a.t - b.t);
    const evTimes = (c.points || []).flatMap((p) => (p.evidence || []).map((e) => e.t)).filter((x) => Number.isFinite(x));
    if (evTimes.length) c.start = Math.min(...evTimes);
    else c.start = _fixTime(c.start, d);
  }
  notes.chapters = (notes.chapters || []).sort((a, b) => a.start - b.start);
  for (const c of notes.concepts || []) {
    const snap = segs.length ? snapToTranscript(`${c.term} ${c.meaning}`, segs) : null;
    c.t = snap && snap.score >= 0.5 ? Math.round(snap.t) : _fixTime(c.t, d);
  }
  for (const f of notes.formulas || []) f.t = _fixTime(f.t, d);
  return notes;
}
export function repairListTimestamps<T extends { t: number }>(list: T[], transcript: Transcript | null | undefined, textOf: (item: T) => string): T[] {
  const segs = transcript?.segments || [];
  const d = Number(transcript?.duration) || 0;
  for (const item of list || []) {
    const snap = segs.length ? snapToTranscript(textOf(item), segs) : null;
    item.t = snap && snap.score >= 0.5 ? Math.round(snap.t) : _fixTime(item.t, d);
  }
  return list;
}
