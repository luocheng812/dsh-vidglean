/** Shared host domain types. Runtime-free: only erased interfaces and types live here. */

/** One transcript segment, in seconds from the start of the video. */
export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
}

/** transcript.json: the source, language and its timestamped segments. */
export interface Transcript {
  source?: string | undefined;
  language?: string | undefined;
  duration?: number | undefined;
  segments: TranscriptSegment[];
}

/** summary.json: the AI summary text plus bookkeeping. */
export interface SummaryFile {
  text?: string | undefined;
  lang?: string | undefined;
  createdAt?: string | undefined;
}

/** A pointer to one transcript segment backing a note line. */
export interface NoteEvidence {
  t: number;
  quote: string;
}

/** One knowledge point inside a notes chapter. */
export interface NotePoint {
  title: string;
  detail: string;
  evidence: NoteEvidence[];
}

/** One chapter of the structured notes. */
export interface NoteChapter {
  start: number;
  title: string;
  summary: string;
  points: NotePoint[];
}

/** A glossary term extracted from the video. */
export interface NoteConcept {
  term: string;
  meaning: string;
  t: number;
}

/** A formula / number / parameter mentioned in the video. */
export interface NoteFormula {
  name: string;
  value: string;
  note: string;
  t: number;
}

/** notes.json: the structured study notes normalized from model output. */
export interface Notes {
  title: string;
  overview: string;
  chapters: NoteChapter[];
  concepts: NoteConcept[];
  formulas: NoteFormula[];
  tips: string[];
  takeaways: string[];
  createdAt?: string | undefined;
}

/** One active-recall flashcard. */
export interface Card {
  q: string;
  a: string;
  t: number;
  tag: string;
}

/** One self-test item. */
export interface QuizItem {
  q: string;
  type: 'choice' | 'short';
  options: string[];
  answer: string;
  explain: string;
  t: number;
}

/** A timestamped citation of a single-video answer. */
export interface Citation {
  t: number | null;
  end?: number | undefined;
  text?: string | undefined;
  label?: number | undefined;
  id?: string | undefined;
  title?: string | undefined;
}

/** One entry of chat.json: an answered follow-up question. */
export interface ChatEntry {
  q: string;
  a: string;
  citations: Citation[];
  at: string;
}

/** Persisted spaced-repetition bookkeeping (see store.normalizeReview and library/sm2). */
export interface ReviewState {
  state: string;
  count: number;
  lastReviewedAt: string | null;
  /** SM-2 easiness factor, clamped to [1.3, 2.5]; default 2.5 for legacy records. */
  ease?: number | undefined;
  /** Current inter-review interval in days (0 = never scheduled). */
  intervalDays?: number | undefined;
  /** Consecutive successful reviews since the last lapse. */
  reps?: number | undefined;
  /** Next due time as an ISO string, or null when not scheduled yet. */
  dueAt?: string | null | undefined;
  /** Number of times a scheduled item was forgotten/lapsed. */
  lapses?: number | undefined;
}

/** Local media file paths recorded by ingest (absolute or video-relative). */
export interface MetaFiles {
  audio?: string | null | undefined;
  video?: string | null | undefined;
  mp4?: string | null | undefined;
}

/** Compact summary stored on the meta after a summary is generated. */
export interface MetaSummaryRef {
  chars?: number | undefined;
  createdAt?: string | undefined;
}

/** Compact summary stored on the meta after notes are generated. */
export interface MetaNotesRef {
  title?: string | undefined;
  chapters?: number | undefined;
}

/** meta.json: everything known about one library video. */
export interface VideoMeta {
  id: string;
  platform?: string | undefined;
  title?: string | undefined;
  author?: string | undefined;
  authorMid?: string | number | null | undefined;
  duration?: number | undefined;
  cover?: string | undefined;
  desc?: string | undefined;
  url?: string | undefined;
  bvid?: string | null | undefined;
  aid?: number | null | undefined;
  cid?: number | null | undefined;
  vid?: string | null | undefined;
  extractor?: string | undefined;
  page?: number | undefined;
  pages?: number | undefined;
  pubdate?: number | undefined;
  stats?: Record<string, unknown> | null | undefined;
  subtitleLangs?: string[] | undefined;
  autoCaptionLangs?: number | undefined;
  status?: string | undefined;
  transcriptSource?: string | null | undefined;
  transcriptChars?: number | undefined;
  summary?: MetaSummaryRef | null | undefined;
  notes?: MetaNotesRef | null | undefined;
  cardCount?: number | undefined;
  createdAt?: string | undefined;
  updatedAt?: string | undefined;
  error?: string | null | undefined;
  files?: MetaFiles | undefined;
  tags?: string[] | undefined;
  collections?: string[] | undefined;
  favorite?: boolean | undefined;
  studiedAt?: string | null | undefined;
  review?: Partial<ReviewState> | null | undefined;
  /** Unknown/legacy fields are preserved on read-modify-write. */
  [key: string]: unknown;
}

/** A listVideos() row: the compact projection of a VideoMeta plus review state. */
export interface VideoSummary {
  id: string;
  platform: string;
  title?: string | undefined;
  author?: string | undefined;
  duration?: number | undefined;
  cover?: string | undefined;
  url?: string | undefined;
  bvid?: string | null | undefined;
  page?: number | undefined;
  status?: string | undefined;
  transcriptSource?: string | null | undefined;
  transcriptChars?: number | undefined;
  hasSummary: boolean;
  hasNotes: boolean;
  cardCount: number;
  createdAt?: string | undefined;
  updatedAt?: string | undefined;
  tags: string[];
  collections: string[];
  favorite: boolean;
  studiedAt: string | null;
  state: string;
  reviewCount: number;
  lastReviewedAt: string | null;
  ease?: number | undefined;
  intervalDays?: number | undefined;
  reps?: number | undefined;
  dueAt?: string | null | undefined;
  lapses?: number | undefined;
  error?: string | null | undefined;
  invalid?: boolean | undefined;
  metaError?: string | undefined;
}

/** getVideo(): the core artifacts of one video (quiz/chat are loaded separately). */
export interface VideoData {
  meta: VideoMeta;
  transcript: Transcript | null;
  summary: SummaryFile | null;
  notes: Notes | null;
  cards: Card[];
}

/** loadVideo(): getVideo() plus quiz and chat. */
export interface LoadedVideo extends VideoData {
  quiz: QuizItem[];
  chat: ChatEntry[];
}

/** Persisted non-secret settings (schema 3); see settings.DEFAULT_SETTINGS. */
/** One generic site override: proxy (empty = use generic proxy) and maxHeight. */
export interface SiteSettingOverride {
  proxy?: string | undefined;
  maxHeight?: number | undefined;
}

export interface Settings {
  asrModel: string;
  language: string;
  keepMedia: boolean;
  provider: string;
  model: string;
  youtubeProxy: string;
  youtubeMaxHeight: number;
  youtubeBrowser: string;
  genericProxy: string;
  genericMaxHeight: number;
  /** Optional per-host overrides for generic sites (hostname -> proxy/maxHeight). */
  perSite?: Record<string, SiteSettingOverride> | undefined;
  biliUid: string;
  biliUname: string;
  embeddingProvider: string;
  embeddingBaseUrl: string;
  embeddingModel: string;
}

/** Credential records read from the DSH credential store. */
export interface Secrets {
  bilibili: { cookie: string; uid: string; uname: string };
  youtube: { content: string };
  /** Per-host generic-site cookies read from the credential store (hostname -> { content }). */
  sites?: Record<string, { content: string }> | undefined;
  credentialsAvailable: boolean;
  migration: string;
}

/** The selected LLM route, or null when none is configured. */
export interface LlmRoute {
  provider: string;
  model: string;
}

/** One streamed chunk from ctx.llm.stream. */
export interface LlmChunk {
  type?: string | undefined;
  text?: string | undefined;
  reason?: { kind?: string; failure?: { message?: string } } | null;
}

/** Options passed to ctx.llm.stream. */
export interface LlmStreamOptions {
  provider: string;
  model: string;
  system?: string | undefined;
  messages: Array<{ role: string; content: Array<{ type: string; text?: string }> }>;
  maxTokens: number;
  sessionId: string;
  signal?: AbortSignal | undefined;
}

/** The slice of the DSH context the AI tasks consume. */
export interface TaskContext {
  llm?: { stream?: (options: LlmStreamOptions) => AsyncIterable<LlmChunk> } | null | undefined;
  agentDefaultModel?: { currentSelection?: () => { provider?: string; model?: string } | null } | null;
}

/** Options shared by the AI task functions (summarize/notes/cards/quiz). */
export interface TaskOpts {
  meta?: VideoMeta | undefined;
  transcript?: Transcript | null | undefined;
  notes?: Notes | null | undefined;
  signal?: AbortSignal | undefined;
  sessionId?: string | undefined;
  force?: boolean | undefined;
  log?: (message: string) => void | undefined;
  onProgress?: (progress: { chunk: number; total: number }) => void;
}

/** A generic job error record. */
export interface JobError {
  message: string;
  code: string | null;
}

/** Progress payload recorded on a job. */
export interface JobProgress {
  mode?: string | undefined;
  phase?: string | undefined;
  phaseKey?: string | undefined;
  current?: number | undefined;
  total?: number | undefined;
  updatedAt?: string | undefined;
  [key: string]: unknown;
}

/** One persisted/in-memory job. */
export interface Job {
  id: string;
  ownerPid?: number | null | undefined;
  action: string;
  params: Record<string, unknown>;
  status: 'running' | 'done' | 'error' | 'cancelled' | 'interrupted';
  logs: string[];
  result: unknown;
  resultRef?: string | null | undefined;
  error: JobError | null;
  progress?: JobProgress | null | undefined;
  startedAt: string;
  updatedAt?: string | undefined;
  finishedAt: string | null;
  controller?: AbortController | undefined;
}

/** One source of a cross-video answer: a video with its ranked transcript segments. */
export interface CrossSource {
  label: number;
  id: string;
  title: string;
  url: string;
  author: string;
  duration: number;
  platform: string;
  score?: number | undefined;
  matchedTerms?: string[] | undefined;
  segments: Array<TranscriptSegment & { score?: number }>;
}

export {};
