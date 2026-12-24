/** dsh-vidglean — video learning assistant for Bilibili, YouTube and other yt-dlp sites. Host entry: wires state, tools and the local HTTP API into the DSH context; the implementation lives in host/. */
import * as store from './src/host/library/store.ts';
import { settingsStore, ctxRefRef } from './src/host/runtime/state.ts';
import { toolsFor } from './src/host/tools.ts';
import { createApiHandler } from './src/host/http/router.ts';
import { API_PREFIX } from './src/host/shared/constants.ts';
import { VERSION } from './src/host/shared/version.ts';
import { resumeJobs } from './src/host/runtime/jobs.ts';
import { createResumeDispatch } from './src/host/http/routes/jobs.ts';
import type { IncomingMessage, ServerResponse } from 'node:http';

export const name = 'dsh-vidglean';
export const inject = ['tools'];
export { VERSION };

/** The subset of the DSH/Cordis plugin context this host uses (see runtime/state.ts for credentials). */
export interface HostContext {
  inject(names: string[], callback: (ctx: HostContext) => void): void;
  effect(fn: () => (() => void) | void, label?: string): void;
  tools?: { register(tool: unknown): () => void };
  webServer?: { register(options: { kind: string; path: string; handler: (req: IncomingMessage, res: ServerResponse) => unknown }): () => void };
  llm?: unknown;
  agentDefaultModel?: { currentSelection?(): { provider?: string; model?: string } | null } | null;
  get?: (name: string) => unknown;
  credentials?: unknown;
  [key: string]: unknown;
}

/**
 * Register the vidglean tool, the /api/vidglean HTTP API and the initial data-root setup
 * against a DSH plugin context. Every registration is effect-scoped and unwinds on unload.
 */
export function apply(ctx: HostContext) {
  const ctxRef = ctxRefRef as unknown as { current: HostContext | null };
  const prevRef = ctxRef.current;
  ctxRef.current = ctx;
  const ai: { llm: HostContext['llm']; agentDefaultModel: HostContext['agentDefaultModel'] } = { llm: null, agentDefaultModel: null };
  ctx.inject(['llm', 'agentDefaultModel'], (aiCtx) => {
    ai.llm = aiCtx.llm;
    ai.agentDefaultModel = aiCtx.agentDefaultModel;
    aiCtx.effect(() => () => {
      ai.llm = null;
      ai.agentDefaultModel = null;
    });
  });
  // expose llm/default-model on a stable object fetched by ref
  const ctxProxy = new Proxy(ctx, {
    get(target, prop: string | symbol) {
      if (prop === 'llm') return ai.llm || target.llm;
      if (prop === 'agentDefaultModel') return ai.agentDefaultModel || target.agentDefaultModel;
      return Reflect.get(target, prop);
    },
  });
  ctxRef.current = ctxProxy;

  ctx.inject(['tools'], (toolCtx) => {
    toolCtx.effect(() => {
      const disposers = toolsFor(ctxRefRef).map((tool) => toolCtx.tools!.register(tool));
      return () => {
        for (const d of disposers)
          try {
            d?.();
          } catch {}
      };
    }, 'dsh-vidglean: tools');
  });

  ctx.inject(['webServer'], (sctx) => {
    sctx.effect(() => {
      const handler = createApiHandler(() => ctxRefRef.current);
      const disposer = sctx.webServer!.register({ kind: 'prefix', path: API_PREFIX, handler });
      return () => {
        try {
          disposer?.();
        } catch {}
      };
    }, 'dsh-vidglean: http api');
  });

  ctx.effect(() => {
    store.ensureRoot().catch(() => {});
    // Restart recovery. ensureMigrated must finish before resumed ops load settings; safe
    // jobs (summary/notes/cards/quiz/export) are re-enqueued under their original job id.
    const migrated = settingsStore.ensureMigrated().catch(() => {});
    migrated
      .then(() => {
        const dispatch = createResumeDispatch({ getCtx: () => ctxRefRef.current, getSettings: () => settingsStore.loadSettings() });
        return resumeJobs({ dispatch });
      })
      .catch(() => {});
    settingsStore.cleanupStaleTempCookies().catch(() => {});
    return () => {
      // Only drop the binding if nobody replaced it after us; the previous value is
      // `{current:null}` (or the prior proxy), never undefined.
      if (ctxRef.current === ctxProxy) ctxRef.current = prevRef;
    };
  }, 'dsh-vidglean: init');
}
