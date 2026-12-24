/** LLM routing and streaming: pick the model and turn ctx.llm.stream into text. */
import { abortError, throwIfAborted } from '../shared/abort.ts';
import { errorLike, StudyError } from '../shared/errors.ts';
import type { LlmChunk, LlmRoute, LlmStreamOptions, TaskContext } from '../shared/types.ts';

const PANEL_SESSION = 'dsh-vidglean';

/** Settings (or any object) that may carry an explicit provider/model override. */
export interface RouteConfig {
  provider?: unknown;
  model?: unknown;
}

export interface StreamCompletionOpts {
  system?: string | undefined;
  prompt?: string | undefined;
  maxTokens?: number | undefined;
  signal?: AbortSignal | undefined;
  sessionId?: string | undefined;
}

export function currentRoute(ctx: TaskContext | null | undefined, config: RouteConfig | null | undefined): LlmRoute | null {
  const provider = String(config?.provider ?? '').trim();
  const model = String(config?.model ?? '').trim();
  if (provider && model) return { provider, model };
  try {
    const sel = ctx?.agentDefaultModel?.currentSelection?.();
    if (sel?.provider && sel?.model) return { provider: String(sel.provider), model: String(sel.model) };
  } catch {}
  return null;
}

/**
 * @param ctx
 * @param route
 * @param opts
 */
export async function streamCompletion(
  ctx: TaskContext | null | undefined,
  route: LlmRoute | null | undefined,
  { system, prompt, maxTokens = 4096, signal, sessionId }: StreamCompletionOpts = {}
): Promise<string> {
  if (!ctx?.llm?.stream) throw new StudyError('NO_LLM', '当前 profile 没有可用的模型服务（ctx.llm）');
  if (!route?.provider || !route?.model) throw new StudyError('NO_MODEL', '还没有可用的默认模型，请先在 DSH 里选一个模型');
  const options: LlmStreamOptions = {
    provider: route.provider,
    model: route.model,
    ...(system !== undefined ? { system } : {}),
    messages: [{ role: 'user', content: [{ type: 'text', ...(prompt !== undefined ? { text: prompt } : {}) }] }],
    maxTokens,
    sessionId: sessionId || PANEL_SESSION,
    ...(signal ? { signal } : {}),
  };
  let text = '';
  let finish: LlmChunk['reason'] = null;
  try {
    for await (const chunk of ctx.llm.stream(options)) {
      if (signal?.aborted) throw abortError();
      if (chunk?.type === 'text-delta') text += chunk.text || '';
      else if (chunk?.type === 'finish') finish = chunk.reason ?? null;
    }
  } catch (e) {
    const err = errorLike(e);
    if (err.name === 'AbortError' || err.code === 'ABORTED' || signal?.aborted) throw err.name === 'AbortError' ? e : abortError();
    throw new StudyError('LLM_FAILED', `模型调用失败：${err.message || String(e)}`);
  }
  if (finish && (finish.kind === 'error' || finish.kind === 'aborted')) {
    if (signal?.aborted) throw abortError();
    throw new StudyError('LLM_FAILED', `模型调用失败：${finish.failure?.message || finish.kind}`);
  }
  throwIfAborted(signal);
  if (!text.trim()) throw new StudyError('LLM_EMPTY', '模型没有返回任何内容');
  return text.trim();
}
