/** Minimal ambient types for the concatenated browser bundle (client.js). */

/* Shared host domain shapes used by the client (type-only imports; nothing is emitted). */
type VgMeta = import('../src/host/shared/types.ts').VideoMeta;
type VgVideo = import('../src/host/shared/types.ts').LoadedVideo;
type VgLibrarySummary = import('../src/host/shared/types.ts').VideoSummary;
type VgReviewRecord = import('../src/host/shared/types.ts').ReviewState;
type VgTranscriptSegment = import('../src/host/shared/types.ts').TranscriptSegment;
type VgNoteChapter = import('../src/host/shared/types.ts').NoteChapter;
type VgNotePoint = import('../src/host/shared/types.ts').NotePoint;
type VgNoteEvidence = import('../src/host/shared/types.ts').NoteEvidence;
type VgNotes = import('../src/host/shared/types.ts').Notes;
type VgNoteConcept = import('../src/host/shared/types.ts').NoteConcept;
type VgNoteFormula = import('../src/host/shared/types.ts').NoteFormula;
type VgCard = import('../src/host/shared/types.ts').Card;
type VgQuizItem = import('../src/host/shared/types.ts').QuizItem;
type VgCitation = import('../src/host/shared/types.ts').Citation;
type VgChatEntry = import('../src/host/shared/types.ts').ChatEntry;
type VgErrorLike = import('../src/host/shared/errors.ts').ErrorLike;
type VgCrossSourceBase = import('../src/host/shared/types.ts').CrossSource;
type VgCrossSource = Omit<VgCrossSourceBase, 'score'> & { score?: number | null | undefined };
/** A library summary row; legacy records may still carry a nested review object. */
type VgLibraryItem = VgLibrarySummary & { review?: Partial<VgReviewRecord> | null | undefined };

/** Parsed JSON body of the client HTTP envelope. */
interface VgApiEnvelope {
  ok?: boolean | undefined;
  error?: string | undefined;
  code?: string | undefined;
  value?: unknown;
}

/** The registered in-page player used by timestamp chips (openAt). */
interface VgActivePlayer {
  id: string;
  seek: (sec?: number | null) => void;
}

/** Markdown renderer props. */
interface VgMarkdownProps {
  text?: string | null | undefined;
  meta?: VgMeta | null | undefined;
}

type VgSetState<T> = (next: T | ((prev: T) => T)) => void;
type VgStringSetter = VgSetState<string>;
type VgFlashOpen = Record<string, boolean | undefined>;
type VgQuizShow = Record<string, string | undefined>;
type VgI18nParams = Record<string, unknown>;
type VgTranslate = (key: string, params?: VgI18nParams) => string;
type VgBoundTranslate = (key: string, params?: VgI18nParams) => unknown;

interface VgLocale {
  bind: (namespace: string) => VgBoundTranslate | null | undefined;
  register?: ((namespace: string, dictionaries: { zh: Record<string, string>; en: Record<string, string> }) => unknown) | undefined;
}
interface VgPluginContext {
  locale?: VgLocale | null | undefined;
  effect: (fn: () => unknown, label?: string) => unknown;
  slots: {
    inject: (name: string, cb: () => unknown) => unknown;
    register: (meta: Record<string, unknown>, component: (...args: never[]) => unknown) => unknown;
  };
}

/* Minimal DOM-like shapes used by the dialog focus helpers and event handlers. */
interface VgFocusable {
  focus?: ((...args: never[]) => void) | undefined;
  isConnected?: boolean | undefined;
}
interface VgContainer extends VgFocusable {
  querySelectorAll?: ((selector: string) => ArrayLike<unknown>) | undefined;
}
interface VgKeyEvent {
  key: string;
  shiftKey?: boolean | undefined;
  isComposing?: boolean | undefined;
  nativeEvent?: { isComposing?: boolean | undefined } | null | undefined;
  preventDefault: () => void;
  stopPropagation: () => void;
  currentTarget?: VgContainer | null | undefined;
}
interface VgMouseEvent {
  target?: unknown;
  currentTarget?: unknown;
  preventDefault: () => void;
  stopPropagation: () => void;
}
interface VgValueEvent {
  target: { value: string };
}
interface VgCheckedEvent {
  target: { checked: boolean };
}
interface VgPickedFile {
  name: string;
  text: () => Promise<string>;
}
interface VgFileEvent {
  target: { value: string; files: ArrayLike<VgPickedFile> | null | undefined };
}
interface VgError extends Error {
  code?: string | number | null | undefined;
  status?: number | undefined;
}

/* Client settings form / host status payloads. */
interface VgSettings {
  hasCookie: boolean;
  hasYoutubeCookies: boolean;
  youtubeProxy: string;
  youtubeMaxHeight: number;
  genericProxy: string;
  genericMaxHeight: number;
  perSite?: Record<string, { proxy?: string | undefined; maxHeight?: number | undefined }> | undefined;
  youtubeBrowser: string;
  asrModel: string;
  language: string;
  keepMedia: boolean;
  cookie: string;
  [key: string]: string | number | boolean | Record<string, { proxy?: string | undefined; maxHeight?: number | undefined }> | undefined;
}
type VgSettingsUpdater = VgSettings | ((prev: VgSettings) => VgSettings);
type VgEditSettings = (updater: VgSettingsUpdater) => void;
interface VgLoadStatusOptions {
  fresh?: boolean | undefined;
}
type VgLoadStatus = (opts?: VgLoadStatusOptions) => Promise<void>;

interface VgModelInfo {
  provider: string;
  model: string;
}
interface VgBiliInfo {
  loggedIn?: boolean | undefined;
  uname?: string | undefined;
  uid?: string | number | undefined;
  mid?: string | number | undefined;
  level?: number | null | undefined;
  configured?: boolean | undefined;
}
interface VgYtAccountInfo {
  cookiesOk?: boolean | undefined;
  cookiesConfigured?: boolean | undefined;
  title?: string | undefined;
}
interface VgStatusAccount {
  bilibili?: VgBiliInfo | undefined;
  youtube?: VgYtAccountInfo | undefined;
}
interface VgStatusSettings {
  hasCookie: boolean;
  hasYoutubeCookies: boolean;
  youtubeProxy?: string | undefined;
  youtubeMaxHeight?: number | undefined;
  youtubeBrowser?: string | undefined;
  genericProxy?: string | undefined;
  genericMaxHeight?: number | undefined;
  perSite?: Record<string, { proxy?: string | undefined; maxHeight?: number | undefined }> | undefined;
  asrModel: string;
  language: string;
  keepMedia: boolean;
}
interface VgEnvDep {
  ok?: boolean | undefined;
  bin?: string | undefined;
  version?: string | undefined;
  model?: string | undefined;
  native?: boolean | undefined;
  modelReady?: boolean | undefined;
  error?: string | undefined;
}
interface VgYtEnv {
  proxy?: string | undefined;
  proxyConfigured?: boolean | undefined;
  cookies?: boolean | undefined;
  maxHeight?: number | undefined;
  browser?: string | undefined;
}
interface VgEnv {
  dataRoot?: string | undefined;
  ffmpeg?: VgEnvDep | undefined;
  asr?: VgEnvDep | undefined;
  ytDlp?: VgEnvDep | undefined;
  qrcode?: VgEnvDep | undefined;
  youtube?: VgYtEnv | undefined;
  cookie?: boolean | undefined;
  [key: string]: unknown;
}
interface VgStatus {
  version?: string | undefined;
  model?: VgModelInfo | null | undefined;
  settings: VgStatusSettings;
  account?: VgStatusAccount | undefined;
  env?: VgEnv | null | undefined;
  [key: string]: unknown;
}
interface VgYtCookies {
  configured?: boolean | undefined;
  storage?: string | undefined;
  bytes?: number | undefined;
}
interface VgAccountEntry {
  loggedIn?: boolean | undefined;
  uname?: string | undefined;
  uid?: string | number | undefined;
  mid?: string | number | undefined;
  level?: number | null | undefined;
  configured?: boolean | undefined;
  cookies?: VgYtCookies | null | undefined;
  [key: string]: unknown;
}
interface VgAccount {
  bilibili?: VgAccountEntry | undefined;
  youtube?: VgAccountEntry | undefined;
  credentialsAvailable?: boolean | undefined;
  migration?: string | undefined;
  [key: string]: unknown;
}
interface VgStoragePart {
  path?: string | undefined;
  files: number;
  bytes: number;
  exists?: boolean | undefined;
}
interface VgStorage {
  dataRoot?: string | undefined;
  settingsFile?: string | undefined;
  settingsExists?: boolean | undefined;
  settingsBytes?: number | undefined;
  libraryDir?: string | undefined;
  libraryCount?: number | undefined;
  parts?: Record<string, VgStoragePart | undefined> | undefined;
  totalBytes?: number | undefined;
  [key: string]: unknown;
}

/* Knowledge-home payload. */
interface VgHomeStats {
  videos?: number | undefined;
  reviewCount?: number | undefined;
  cards?: number | undefined;
  quiz?: number | undefined;
  chapters?: number | undefined;
  concepts?: number | undefined;
  [key: string]: unknown;
}
interface VgHomeQueueItem {
  id: string;
  title?: string | undefined;
  platform?: string | undefined;
  duration?: number | undefined;
  state?: string | undefined;
  reviewCount?: number | undefined;
  lastReviewedAt?: string | null | undefined;
  cardCount?: number | undefined;
  quiz?: number | undefined;
  reason: string;
  dueAt?: string | null | undefined;
  intervalDays?: number | undefined;
  ease?: number | undefined;
}
interface VgHomeRecentItem {
  id: string;
  title?: string | undefined;
  platform?: string | undefined;
  state?: string | undefined;
  cardCount?: number | undefined;
  quiz?: number | undefined;
}
interface VgHomeConcept {
  term: string;
  meaning?: string | undefined;
  t?: number | undefined;
  id: string;
  title?: string | undefined;
  platform?: string | undefined;
  credits?: number | undefined;
}
interface VgHomeData {
  stats?: VgHomeStats | undefined;
  queue?: VgHomeQueueItem[] | undefined;
  concepts?: VgHomeConcept[] | undefined;
  recent?: VgHomeRecentItem[] | undefined;
  [key: string]: unknown;
}

/* Jobs and their action-specific results. */
interface VgProgress {
  mode?: string | undefined;
  phase?: string | undefined;
  phaseKey?: string | undefined;
  phaseParams?: VgI18nParams | undefined;
  current?: number | undefined;
  total?: number | undefined;
  percent?: number | undefined;
  updatedAt?: string | undefined;
  [key: string]: unknown;
}
interface VgJobError {
  message?: string | undefined;
  code?: string | null | undefined;
  [key: string]: unknown;
}
interface VgJobParams {
  id?: string | undefined;
  question?: string | undefined;
  url?: string | undefined;
  title?: string | undefined;
  [key: string]: unknown;
}
interface VgJobInfo {
  id: string;
  action?: string | undefined;
  params?: VgJobParams | undefined;
  status?: string | undefined;
  startedAt?: string | undefined;
  finishedAt?: string | null | undefined;
  error?: VgJobError | null | undefined;
  progress?: VgProgress | null | undefined;
  logs?: string[] | undefined;
  synthetic?: boolean | undefined;
  cancelling?: boolean | undefined;
  [key: string]: unknown;
}
interface VgAskRetrieval {
  mode?: string | undefined;
  model?: string | undefined;
  [key: string]: unknown;
}
interface VgJobResult {
  id?: string | undefined;
  text?: string | undefined;
  citations?: VgCitation[] | undefined;
  sources?: VgCrossSource[] | undefined;
  retrieval?: VgAskRetrieval | null | undefined;
  path?: string | undefined;
  chunks?: number | undefined;
  embedded?: number | undefined;
  reused?: number | undefined;
  dim?: number | undefined;
  notes?: unknown;
  summary?: unknown;
  summaryError?: unknown;
  notesError?: unknown;
  cardsError?: unknown;
  quizError?: unknown;
  [key: string]: unknown;
}
interface VgLearnResult extends VgJobResult {
  id: string;
}
interface VgAskResult {
  text: string;
  citations: VgCitation[];
}
interface VgReindexResult {
  chunks?: number | undefined;
  embedded?: number | undefined;
  reused?: number | undefined;
  dim?: number | undefined;
  [key: string]: unknown;
}
interface VgJobDetail extends VgJobInfo {
  logs: string[];
  result: VgJobResult | null;
  resultRef?: string | null | undefined;
}
interface VgJobToken {
  action: string;
  resumed?: boolean | undefined;
}
interface VgAskAllResult {
  text: string;
  citations: VgCitation[];
  sources: VgCrossSource[];
  retrieved?: number | undefined;
  retrieval?: VgAskRetrieval | null | undefined;
  [key: string]: unknown;
}
interface VgAskSeed {
  question: string;
  result: VgAskAllResult;
}

/* Knowledge-base status, search and ask payloads. */
interface VgKbProbe {
  ok?: boolean | undefined;
  reachable?: boolean | undefined;
  modelInstalled?: boolean | undefined;
  ms?: number | undefined;
  error?: string | undefined;
  [key: string]: unknown;
}
interface VgKbTotals {
  videos?: number | undefined;
  indexedVideos?: number | undefined;
  chunks?: number | undefined;
  embedded?: number | undefined;
  missing?: number | undefined;
  bytes?: number | undefined;
  [key: string]: unknown;
}
interface VgKbVideo {
  id: string;
  title?: string | undefined;
  platform?: string | undefined;
  chunks?: number | undefined;
  embedded?: number | undefined;
  model?: string | undefined;
  modelMatch?: boolean | undefined;
  dim?: number | undefined;
  updatedAt?: string | undefined;
  indexed?: boolean | undefined;
  bytes?: number | undefined;
  [key: string]: unknown;
}
interface VgKbPaths {
  dataRoot: string;
  library: string;
  embeddings: string;
  searchIndex: string;
}
interface VgKbStatus {
  schema?: number | undefined;
  provider: string;
  enabled: boolean;
  model: string;
  baseUrl: string;
  dim: number;
  probe: VgKbProbe;
  ready?: boolean | undefined;
  totals: VgKbTotals;
  needsReindex: string[];
  videos: VgKbVideo[];
  paths: VgKbPaths;
  updatedAt?: string | undefined;
  [key: string]: unknown;
}
interface VgKbHitRef {
  id?: string | undefined;
  kind?: string | undefined;
  title?: string | undefined;
  start?: number | null | undefined;
  end?: number | null | undefined;
  text?: string | undefined;
}
interface VgKbHit extends VgKbHitRef {
  id: string;
  kind: string;
  title: string;
  start: number;
  end: number;
  text: string;
  platform?: string | undefined;
  author?: string | undefined;
  duration?: number | undefined;
  url?: string | undefined;
  score?: number | undefined;
  semantic?: number | null | undefined;
  lexical?: number | null | undefined;
}
interface VgKbSearchResult {
  query?: string | undefined;
  hits: VgKbHit[];
  mode?: string | undefined;
  requestedMode?: string | undefined;
  degraded?: boolean | undefined;
  reason?: string | undefined;
  tookMs?: number | undefined;
  stats?: Record<string, unknown> | undefined;
}
interface VgKbFilters {
  platform: string;
  tag: string;
  collection: string;
}
interface VgEmbeddingDraft {
  embeddingProvider: string;
  embeddingBaseUrl: string;
  embeddingModel: string;
}
interface VgLibrarySearchHit {
  id: string;
  title?: string | undefined;
  snippet?: string | undefined;
  platform?: string | undefined;
  [key: string]: unknown;
}

/* Other API payloads. */
interface VgQrResponse {
  key?: string | undefined;
  url?: string | undefined;
  dataUrl?: string | undefined;
  ascii?: string | undefined;
  error?: string | undefined;
}
interface VgQrPollResult {
  ok?: boolean | undefined;
  state?: string | undefined;
  userId?: string | undefined;
  message?: string | undefined;
  error?: string | undefined;
}
interface VgYtLoginState {
  active?: boolean | undefined;
  phase?: string | undefined;
  loggedIn?: boolean | undefined;
  error?: string | undefined;
  configured?: boolean | undefined;
  ytCookieCount?: number | undefined;
  cookieCount?: number | undefined;
  [key: string]: unknown;
}
interface VgYtTestResult {
  ok?: boolean | undefined;
  browser?: string | undefined;
  ms?: number | undefined;
  title?: string | undefined;
  message?: string | undefined;
  code?: string | undefined;
}
interface VgVideoTagsResponse {
  id?: string | undefined;
  tags: string[];
  collections: string[];
  favorite: boolean;
}
interface VgReviewResponse {
  id?: string | undefined;
  state: string;
  count: number;
  lastReviewedAt: string | null;
  ease?: number | undefined;
  intervalDays?: number | undefined;
  reps?: number | undefined;
  dueAt?: string | null | undefined;
  lapses?: number | undefined;
}
interface VgKnowledgePackResult {
  dir: string;
  manifest: { count: number };
}
interface VgClearJobsResult {
  removed: number;
}
interface VgBiliSaveResult {
  verified?: boolean | undefined;
  uname?: string | undefined;
  hasCookie?: boolean | undefined;
}
interface VgYtCookieResult {
  configured?: boolean | undefined;
  deleted?: boolean | undefined;
}
interface VgYtLoginFinish {
  configured?: boolean | undefined;
  ytCookieCount?: number | undefined;
  cookieCount?: number | undefined;
}
interface VgStorageCleanResult {
  removed: number;
  freed: number;
}
interface VgImportError {
  id?: string | undefined;
  message?: string | undefined;
}
interface VgImportResult {
  dir?: string | undefined;
  imported?: string[] | undefined;
  skipped?: string[] | undefined;
  errors?: VgImportError[] | undefined;
}
interface VgOpenFolderResult {
  opened?: string | undefined;
}
type VgHostErrorCode =
  | 'JOB_CONFLICT'
  | 'META_LOCK_TIMEOUT'
  | 'BAD_SETTING'
  | 'BODY_TOO_LARGE'
  | 'JOB_INTERRUPTED'
  | 'NO_LLM'
  | 'NO_MODEL'
  | 'YOUTUBE_COOKIE_DB_LOCKED'
  | 'YOUTUBE_COOKIE_DECRYPT'
  | 'YOUTUBE_COOKIE_DB_MISSING'
  | 'YOUTUBE_BOT'
  | 'YOUTUBE_PRIVATE'
  | 'YOUTUBE_MEMBERS';

/* Dialog, partial-banner and small UI helper shapes. */
type VgResolveDialog = (ok: boolean) => void;
interface VgDialogState {
  title?: string | undefined;
  description?: string | undefined;
  confirmLabel?: string | undefined;
  cancelLabel?: string | undefined;
  tone?: string | undefined;
  resolve: VgResolveDialog;
}
interface VgConfirmOptions {
  title?: string | undefined;
  description?: string | undefined;
  confirmLabel?: string | undefined;
  cancelLabel?: string | undefined;
  tone?: string | undefined;
}
interface VgSeek {
  id: string;
  sec: number;
}
interface VgPartialFail {
  key: string;
  label: string;
  message: string;
}
interface VgPartial {
  id: string;
  fails: VgPartialFail[];
}
interface VgCookieSourceFile {
  kind: 'file';
  name: string;
}
interface VgCookieSourceSaved {
  kind: 'saved';
}
type VgCookieSource = VgCookieSourceFile | VgCookieSourceSaved;
interface VgReviewSource {
  state?: string | undefined;
  count?: number | undefined;
  reviewCount?: number | undefined;
  review?: Partial<VgReviewRecord> | null | undefined;
  lastReviewedAt?: string | null | undefined;
  ease?: number | undefined;
  intervalDays?: number | undefined;
  reps?: number | undefined;
  dueAt?: string | null | undefined;
  lapses?: number | undefined;
}

/* Function-component props (the bundle renders with React.createElement). */
interface VgAppHeaderProps {
  status: VgStatus | null;
  tab: string;
  url: string;
  busy: string;
  error: string;
  packMsg: string;
  packBusy: boolean;
  setUrl: VgStringSetter;
  setError: VgStringSetter;
  setSettingsTab: VgStringSetter;
  setTab: VgStringSetter;
  openSettings: () => void;
  backFromSettings: () => void;
  doLearn: (ingestOnly: boolean) => Promise<void>;
  exportKnowledgePack: () => Promise<void>;
  openKb?: (() => void) | undefined;
}
interface VgLibraryPaneProps {
  library: VgLibraryItem[];
  visibleLibrary: VgLibraryItem[];
  current: VgVideo | null;
  libFilter: string;
  libStatus: string;
  libTag: string;
  libCollection: string;
  libReview: string;
  libQuery: string;
  kbSearchHits: VgLibrarySearchHit[] | null;
  kbSearchQ: string;
  kbSearchBusy: boolean;
  filtersActive: boolean;
  clearFilters: () => void;
  clearKbSearch: () => void;
  runKbSearch: () => Promise<void>;
  openVideo: (id: string) => Promise<VgVideo | null>;
  openHome: () => void;
  setLibFilter: VgStringSetter;
  setLibStatus: VgStringSetter;
  setLibTag: VgStringSetter;
  setLibCollection: VgStringSetter;
  setLibReview: VgStringSetter;
  setLibQuery: VgStringSetter;
}
interface VgVideoActionsContext {
  url: string;
  current: VgVideo | null;
  activeJobId: string;
  packBusy: boolean;
  favBusy: boolean;
  askBusy: boolean;
  question: string;
  tab: string;
  libQuery: string;
  libFilter: string;
  libTag: string;
  libCollection: string;
  reviewBusy: boolean;
  loadJobHistory: () => Promise<void>;
  prevTabRef: { current: string };
  pollRef: { current: number | null };
  aliveRef: { current: boolean };
  currentRef: { current: VgVideo | null };
  busyRef: { current: string };
  jobRef: { current: VgJobToken | null };
  askRef: { current: boolean };
  openSeqRef: { current: number };
  searchSeqRef: { current: number };
  tagSaveRef: { current: boolean };
  refreshLibrary: () => Promise<void>;
  loadHome: () => Promise<void>;
  loadStatus: VgLoadStatus;
  loadAccount: () => Promise<void>;
  loadStorage: () => Promise<void>;
  setTab: VgStringSetter;
  setError: VgStringSetter;
  setLogs: VgSetState<string[]>;
  setBusy: VgStringSetter;
  setActiveJobId: VgStringSetter;
  setCurrent: VgSetState<VgVideo | null>;
  setLibrary: VgSetState<VgLibraryItem[]>;
  setFlashOpen: VgSetState<VgFlashOpen>;
  setQuizShow: VgSetState<VgQuizShow>;
  setTagEdit: VgStringSetter;
  setCollectionEdit: VgStringSetter;
  setReviewBusy: VgSetState<boolean>;
  setPackMsg: VgStringSetter;
  setPackBusy: VgSetState<boolean>;
  setPartial: VgSetState<VgPartial | null>;
  setUrl: VgStringSetter;
  setAskBusy: VgSetState<boolean>;
  setQuestion: VgStringSetter;
  setKbSearchBusy: VgSetState<boolean>;
  setKbSearchHits: VgSetState<VgLibrarySearchHit[] | null>;
  setKbSearchQ: VgStringSetter;
  setFavBusy: VgSetState<boolean>;
  setLibQuery: VgStringSetter;
  setJobProgress: VgSetState<VgProgress | null>;
  confirmDialog: (opts?: VgConfirmOptions) => Promise<boolean>;
}
interface VgSettingsActionsContext {
  settings: VgSettings;
  ytCookieText: string;
  qrTimer: { current: number | null };
  qrTick: { current: number | null };
  settingsDirtyRef: { current: Record<string, boolean> };
  settingsRef: { current: VgSettings };
  qrSessionRef: { current: number };
  importRef: { current: boolean };
  ytLoginTimerRef: { current: number | null };
  ytLoginSessionRef: { current: number };
  loadStatus: VgLoadStatus;
  loadAccount: () => Promise<void>;
  loadStorage: () => Promise<void>;
  refreshLibrary: () => Promise<void>;
  setQr: VgSetState<VgQrResponse | null>;
  setQrLeft: VgSetState<number>;
  setQrMsg: VgStringSetter;
  setYtTestBusy: VgSetState<boolean>;
  setYtTestMsg: VgStringSetter;
  setSettings: VgSetState<VgSettings>;
  setYtLogin: VgSetState<VgYtLoginState | null>;
  setYtLoginMsg: VgStringSetter;
  setYtLoginBusy: VgSetState<boolean>;
  ytLoginBusy: boolean;
  setSettingsMsg: VgStringSetter;
  setYtCookieText: VgStringSetter;
  setStorageMsg: VgStringSetter;
  importDir: string;
  importOverwrite: boolean;
  importMerge: boolean;
  importBusy: boolean;
  setImportDir: VgStringSetter;
  setImportOverwrite: VgSetState<boolean>;
  setImportMerge: VgSetState<boolean>;
  setImportBusy: VgSetState<boolean>;
  confirmDialog: (opts?: VgConfirmOptions) => Promise<boolean>;
  ytLogin: VgYtLoginState | null;
  ytLoginMsg: string;
}
interface VgSettingsViewProps {
  settingsTab: string;
  status: VgStatus | null;
  settings: VgSettings;
  settingsMsg: string;
  setSettings: VgEditSettings;
  setSettingsTab: VgStringSetter;
  setSettingsMsg: VgStringSetter;
  account: VgAccount | null;
  storage: VgStorage | null;
  storageMsg: string;
  loadStatus: VgLoadStatus;
  loadAccount: () => Promise<void>;
  loadStorage: () => Promise<void>;
  setStorageMsg: VgStringSetter;
  qr: VgQrResponse | null;
  qrMsg: string;
  qrLeft: number;
  ytCookieText: string;
  setYtCookieText: VgStringSetter;
  ytTestBusy: boolean;
  ytTestMsg: string;
  ytLogin: VgYtLoginState | null;
  ytLoginMsg: string;
  ytLoginBusy: boolean;
  startChromeLogin: () => Promise<void>;
  cancelChromeLogin: () => Promise<void>;
  finishChromeLogin: (session?: number) => Promise<void>;
  authedYt: boolean;
  ytFileRef: { current: { click: () => void } | null };
  openBiliQr: () => Promise<void>;
  closeBiliQr: () => void;
  ownBiliSave: () => Promise<void>;
  ownYoutubeSave: () => Promise<void>;
  ownTranscribeSave: () => Promise<void>;
  biliLogout: () => Promise<void>;
  testYoutube: () => Promise<void>;
  saveYtCookieText: () => Promise<void>;
  onPickYtCookieFile: (e: VgFileEvent) => Promise<void>;
  clearYtCookies: () => Promise<void>;
  cleanStorage: () => Promise<void>;
  openFolder: (which: string) => Promise<void>;
  copyPath: (p: string | null | undefined) => Promise<void>;
  importDir: string;
  importOverwrite: boolean;
  importMerge: boolean;
  importBusy: boolean;
  setImportDir: VgStringSetter;
  setImportOverwrite: VgSetState<boolean>;
  setImportMerge: VgSetState<boolean>;
  setImportBusy: VgSetState<boolean>;
  importKnowledgePack: () => Promise<void>;
}
interface VgSettingsTabSubProps {
  account: VgAccount | null;
  settings: VgSettings;
  status: VgStatus | null;
  storage: VgStorage | null;
}
interface VgSettingsTabBarProps extends VgSettingsTabSubProps {
  settingsTab: string;
  loadAccount: () => Promise<void>;
  loadStorage: () => Promise<void>;
  setSettingsTab: VgStringSetter;
  setSettingsMsg: VgStringSetter;
}
interface VgAccountCardProps {
  kind: 'bilibili' | 'youtube';
  account: VgAccount | null;
  loadAccount: () => Promise<void>;
}
interface VgPlayerBarProps {
  meta?: VgMeta | null | undefined;
  mediaRef: { current: HTMLMediaElement | null };
  seek: VgSeek | null;
}
interface VgViewHomeProps {
  home: VgHomeData | null;
  library: VgLibraryItem[];
  openVideo: (id: string) => Promise<VgVideo | null>;
  openFromHome?: ((id: string, toTab?: string) => Promise<VgVideo | null>) | undefined;
  homeAll: boolean;
  setHomeAll: VgSetState<boolean>;
  setSeek: VgSetState<VgSeek | null>;
  openKb?: (() => void) | undefined;
}
interface VgKbFilterBarProps {
  library?: VgLibraryItem[] | null | undefined;
  filters?: VgKbFilters | null | undefined;
  setFilter: (key: string, value: string) => void;
  disabled?: boolean | undefined;
}
interface VgKbSearchPaneProps {
  query: string;
  setQuery: VgStringSetter;
  mode: string;
  setMode: VgStringSetter;
  busy: boolean;
  res: VgKbSearchResult | null;
  err: string;
  runSearch: (query?: string) => Promise<void>;
  library?: VgLibraryItem[] | null | undefined;
  filters?: VgKbFilters | null | undefined;
  setFilter: (key: string, value: string) => void;
  openHit: (hit: VgKbHitRef) => void;
}
interface VgKbAskPaneProps {
  askQ: string;
  setAskQ: VgStringSetter;
  askBusy: boolean;
  askRes: VgAskAllResult | null;
  askErr: string;
  askProgress: VgProgress | null;
  askLogs: string[];
  canCancel: boolean;
  runAsk: (query?: string) => Promise<void>;
  cancelAsk: () => Promise<void>;
  openHit: (hit: VgKbHitRef) => void;
  openSource: (source: VgCrossSource) => void;
  library?: VgLibraryItem[] | null | undefined;
  filters?: VgKbFilters | null | undefined;
  setFilter: (key: string, value: string) => void;
}
interface VgKbDataPaneProps {
  status: VgKbStatus | null;
  loadStatus: (probe?: boolean) => Promise<void>;
  reindexing: boolean;
  reindexLog: string;
  reindexErr: string;
  error: string;
  progress: VgProgress | null;
  logs: string[];
  cancelReindex: () => void;
  draft: VgEmbeddingDraft;
  setDraft: VgSetState<VgEmbeddingDraft | null>;
  saving: boolean;
  msg: string;
  saveEmbedding: () => Promise<void>;
}
type VgRunJob = (action: string, params: Record<string, unknown>, label?: string) => Promise<VgJobDetail | null>;
interface VgKbAppProps {
  canGoStudy?: boolean | undefined;
  openStudy?: (() => void) | undefined;
  onOpenHit?: ((hit: VgKbHitRef) => void) | undefined;
  library?: VgLibraryItem[] | undefined;
  askSeedRef?: { current: VgAskSeed | null } | undefined;
  filters?: VgKbFilters | undefined;
  onFilterChange?: ((key: string, value: string) => void) | undefined;
  runJob?: VgRunJob | undefined;
  cancelJob?: (() => Promise<void>) | undefined;
  busy?: string | undefined;
  jobProgress?: VgProgress | null | undefined;
  logs?: string[] | undefined;
  error?: string | undefined;
}
interface VgTranscriptProps {
  current: VgVideo | null;
  meta: VgMeta;
}
interface VgAskProps {
  current: VgVideo | null;
  meta: VgMeta;
  question: string;
  setQuestion: VgStringSetter;
  ask: () => Promise<void>;
  askBusy: boolean;
}
interface VgJobHistoryListProps {
  jobHistory: VgJobInfo[];
  jobHistoryBusy: boolean;
  jobHistoryMsg: string;
  jobHistoryErr: string;
  loadJobHistory?: (() => Promise<void>) | undefined;
  clearJobHistory?: (() => Promise<void>) | undefined;
}
interface VgProgressViewProps extends VgJobHistoryListProps {
  busy: string;
  error: string;
  activeJobId: string;
  cancelJob: () => Promise<void>;
  logs: string[];
  setTab: VgStringSetter;
  jobProgress: VgProgress | null;
}
interface VgPartialBannerProps {
  partial: VgPartial | null;
  current: VgVideo | null;
  doTabAction: (action: string) => Promise<void>;
  setPartial: VgSetState<VgPartial | null>;
}
interface VgOverviewProps {
  meta: VgMeta | null | undefined;
  busy: string;
  doDelete: () => Promise<void>;
  doExport: (format?: string) => Promise<void>;
  doExportSrt: () => Promise<void>;
  doTabAction: (action: string) => Promise<void>;
  favBusy: boolean;
  reviewBusy: boolean;
  saveTagsFor: (id: string, tags: string) => Promise<boolean>;
  setTagEdit: VgStringSetter;
  tagEdit: string;
  toggleFavorite: () => Promise<void>;
  saveCollectionsFor: (id: string, collections: string) => Promise<boolean>;
  setCollectionEdit: VgStringSetter;
  collectionEdit: string;
  setReviewState: (state: string, grade?: string) => Promise<void>;
}
interface VgStudyViewProps {
  current: VgVideo | null;
  meta: VgMeta;
  busy: string;
  doTabAction: (action: string) => Promise<void>;
}
interface VgCardsProps extends VgStudyViewProps {
  flashOpen: VgFlashOpen;
  setFlashOpen: VgSetState<VgFlashOpen>;
}
interface VgQuizProps extends VgStudyViewProps {
  quizShow: VgQuizShow;
  setQuizShow: VgSetState<VgQuizShow>;
}
interface VgConfirmDialogProps {
  dialog: VgDialogState | null;
  onClose: (ok: boolean) => void;
}
interface VgPanelIconProps {
  size?: number | undefined;
}

interface Window {
  __ModuleLoader__: {
    load: (mod: { id: string; factory: (require: (id: string) => unknown) => unknown }) => void;
  };
}

declare module 'react' {
  export interface ReactElement {
    type: unknown;
    props: Record<string, unknown>;
    key?: string | number | null | undefined;
  }
  export type ReactNode = ReactElement | string | number | boolean | null | undefined | ReactNode[];
  export interface CSSProperties {
    [key: string]: string | number | undefined;
  }
  export interface RefObject<T> {
    current: T;
  }
  export interface SyntheticEvent {
    key: string;
    target: unknown;
    currentTarget: unknown;
    preventDefault: () => void;
    stopPropagation: () => void;
    shiftKey?: boolean | undefined;
  }
  export type ReactComponentType = string | ((props: never) => ReactNode) | symbol;
  export function createElement(type: ReactComponentType, props?: object | null, ...children: ReactNode[]): ReactElement;
  export const Fragment: symbol;
  export function useState<T>(initial: T | (() => T)): [T, (next: T | ((prev: T) => T)) => void];
  export function useEffect(effect: () => void | (() => void), deps?: readonly unknown[]): void;
  export function useRef<T>(initial: T): RefObject<T>;
  export function useCallback<T extends (...args: never[]) => unknown>(fn: T, deps: readonly unknown[]): T;
  const React: {
    createElement: typeof createElement;
    Fragment: typeof Fragment;
    useState: typeof useState;
    useEffect: typeof useEffect;
    useRef: typeof useRef;
    useCallback: typeof useCallback;
  };
  export default React;
}
