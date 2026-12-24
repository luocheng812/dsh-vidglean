/** LLM routing and streaming: pick the model and turn ctx.llm.stream into text. */
import { abortError, throwIfAborted } from '../shared/abort.ts';
import { StudyError } from '../shared/errors.ts';

const PANEL_SESSION = 'dsh-vidglean';

export function currentRoute(ctx: any, config: any) {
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
 * @param {any} ctx
 * @param {{ provider: string, model: string } | null} route
 * @param {{ system?: string, prompt?: string, maxTokens?: number, signal?: AbortSignal, sessionId?: string }} [opts]
 */
export async function streamCompletion(ctx: any, route: any, { system, prompt, maxTokens = 4096, signal, sessionId }: any = {}) {
  if (!ctx?.llm?.stream) throw new StudyError('NO_LLM', '当前 profile 没有可用的模型服务（ctx.llm）');
  if (!route?.provider || !route?.model) throw new StudyError('NO_MODEL', '还没有可用的默认模型，请先在 DSH 里选一个模型');
  const options = {
    provider: route.provider,
    model: route.model,
    system,
    messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
    maxTokens,
    sessionId: sessionId || PANEL_SESSION,
    ...(signal ? { signal } : {}),
  };
  let text = '';
  let finish: any = null;
  try {
    for await (const chunk of ctx.llm.stream(options)) {
      if (signal?.aborted) throw abortError();
      if (chunk?.type === 'text-delta') text += chunk.text || '';
      else if (chunk?.type === 'finish') finish = chunk.reason ?? null;
    }
  } catch (e: any) {
    if (e?.name === 'AbortError' || e?.code === 'ABORTED' || signal?.aborted) throw e?.name === 'AbortError' ? e : abortError();
    throw new StudyError('LLM_FAILED', `模型调用失败：${e?.message || e}`);
  }
  if (finish && (finish.kind === 'error' || finish.kind === 'aborted')) {
    if (signal?.aborted) throw abortError();
    throw new StudyError('LLM_FAILED', `模型调用失败：${finish.failure?.message || finish.kind}`);
  }
  throwIfAborted(signal);
  if (!text.trim()) throw new StudyError('LLM_EMPTY', '模型没有返回任何内容');
  return text.trim();
}
