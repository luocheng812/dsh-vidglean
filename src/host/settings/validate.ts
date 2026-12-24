/** Validation for POST /settings patches (kept out of the router for direct unit testing). */

export const ASR_MODELS = new Set(['tiny', 'base', 'small', 'medium', 'large-v3']);
export const SETTING_LANGS = new Set(['zh', 'en', 'auto', 'ja', 'ko']);
export const MAX_HEIGHT_CHOICES = new Set([360, 480, 720, 1080]);
/** Browsers yt-dlp can read cookies from (`--cookies-from-browser`); '' means no browser source. */
export const YOUTUBE_BROWSER_CHOICES: readonly string[] = ['chrome', 'edge', 'firefox', 'brave', 'chromium', 'opera', 'vivaldi'];
/** Validate POST /settings values; returns a user-facing error message or null. */
export function validateSettingsPatch(body: unknown): string | null {
  if (body == null || typeof body !== 'object' || Array.isArray(body)) return '设置内容必须是 JSON 对象';
  for (const [k, v] of Object.entries(body)) {
    if (k === 'keepMedia') {
      if (typeof v !== 'boolean') return 'keepMedia 必须是布尔值';
      continue;
    }
    if (k === 'perSite') {
      if (v == null || typeof v !== 'object' || Array.isArray(v)) return 'perSite 必须是 host -> {proxy?, maxHeight?} 的对象';
      const entries = Object.entries(v as Record<string, unknown>);
      if (entries.length > 100) return 'perSite 最多 100 个站点';
      for (const [host, rawEntry] of entries) {
        const h = host.trim().toLowerCase();
        if (!h || !/^[a-z0-9.-]+$/.test(h) || h.length > 253) return `perSite host 不合法：${host}`;
        if (rawEntry == null || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) return `perSite[${host}] 必须是对象`;
        const entry = rawEntry as Record<string, unknown>;
        for (const ek of Object.keys(entry)) if (ek !== 'proxy' && ek !== 'maxHeight') return `perSite[${host}] 不支持的字段：${ek}`;
        if (entry['proxy'] !== undefined) {
          if (typeof entry['proxy'] !== 'string' || entry['proxy'].length > 2048) return `perSite[${host}].proxy 必须是不超过 2048 字符的字符串`;
          const pv = entry['proxy'].trim();
          if (pv && !/^(https?|socks5h?|socks4a?):\/\/[^\s]+$/i.test(pv)) return `perSite[${host}].proxy 需要形如 http://127.0.0.1:7890 或 socks5://... 的地址`;
        }
        if (entry['maxHeight'] !== undefined && (typeof entry['maxHeight'] !== 'number' || !Number.isInteger(entry['maxHeight']) || !MAX_HEIGHT_CHOICES.has(entry['maxHeight']))) {
          return `perSite[${host}].maxHeight 只能是 360 / 480 / 720 / 1080`;
        }
      }
      continue;
    }
    if (k === 'youtubeMaxHeight' || k === 'genericMaxHeight') {
      if (typeof v !== 'number' || !Number.isInteger(v) || !MAX_HEIGHT_CHOICES.has(v)) return `${k} 只能是 360 / 480 / 720 / 1080`;
      continue;
    }
    if (typeof v !== 'string') return `${k} 必须是字符串`;
    if (v.length > 2048) return `${k} 过长`;
    if (k === 'asrModel') {
      if (!ASR_MODELS.has(v)) return `asrModel 不支持：${v}（可选 tiny/base/small/medium/large-v3）`;
    } else if (k === 'language') {
      if (!SETTING_LANGS.has(v)) return `language 不支持：${v}（可选 zh/en/auto/ja/ko）`;
    } else if (k === 'youtubeProxy' || k === 'genericProxy') {
      const t = v.trim();
      if (t && !/^(https?|socks5h?|socks4a?):\/\/[^\s]+$/i.test(t)) return `${k} 需要形如 http://127.0.0.1:7890 或 socks5://127.0.0.1:7890 的地址`;
    } else if (k === 'youtubeBrowser') {
      if (v !== '' && !YOUTUBE_BROWSER_CHOICES.includes(v)) return `youtubeBrowser 不支持：${v}`;
    } else if (k === 'provider' || k === 'model') {
      if (v.trim() && /\s/.test(v.trim())) return `${k} 不能包含空白字符`;
    } else if (k === 'embeddingProvider') {
      if (!['ollama', 'off'].includes(v)) return `embeddingProvider 不支持：${v}（可选 ollama / off）`;
    } else if (k === 'embeddingBaseUrl') {
      const t = v.trim();
      if (t && !/^(https?):\/\/[^\s]+$/i.test(t)) return 'embeddingBaseUrl 需要形如 http://127.0.0.1:11434 的地址';
    } else if (k === 'embeddingModel') {
      if (v.trim() && /\s/.test(v.trim())) return 'embeddingModel 不能包含空白字符';
      if (v.length > 200) return 'embeddingModel 过长';
    }
  }
  return null;
}
