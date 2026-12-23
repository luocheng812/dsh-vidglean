/** dsh-vidglean — video learning assistant for Bilibili, YouTube and other yt-dlp sites. Host entry: wires state, tools and the local HTTP API into the DSH context; the implementation lives in host/. */
import * as store from './src/host/library/store.ts';
import { settingsStore, ctxRefRef } from './src/host/runtime/state.ts';
import { toolsFor } from './src/host/tools.ts';
import { createApiHandler } from './src/host/http/router.ts';
import { API_PREFIX } from './src/host/shared/constants.ts';
import { VERSION } from './src/host/shared/version.ts';
import { resumeJobs } from './src/host/runtime/jobs.ts';
import { createResumeDispatch } from './src/host/http/routes/jobs.ts';

export const name = 'dsh-vidglean';
export const inject = ['tools'];
export { VERSION };

/**
 * Register the vidglean tool, the /api/vidglean HTTP API and the initial data-root setup
 * against a DSH plugin context. Every registration is effect-scoped and unwinds on unload.
 */
export function apply(ctx: any) {
  const prevRef = ctxRefRef.current;
  ctxRefRef.current = ctx;
  const ai = { llm: null, agentDefaultModel: null };
  ctx.inject(['llm', 'agentDefaultModel'], (aiCtx: any) => {
    ai.llm = aiCtx.llm;
    ai.agentDefaultModel = aiCtx.agentDefaultModel;
    aiCtx.effect(() => () => {
      ai.llm = null;
      ai.agentDefaultModel = null;
    });
  });
  // expose llm/default-model on a stable object fetched by ref
  const ctxProxy = new Proxy(ctx, {
    get(target: any, prop: any) {
      if (prop === 'llm') return ai.llm || target.llm;
      if (prop === 'agentDefaultModel') return ai.agentDefaultModel || target.agentDefaultModel;
      return target[prop];
    },
  });
  ctxRefRef.current = ctxProxy;

  ctx.inject(['tools'], (toolCtx: any) => {
    toolCtx.effect(() => {
      const disposers = toolsFor(ctxRefRef).map((tool: any) => toolCtx.tools.register(tool));
      return () => {
        for (const d of disposers)
          try {
            d?.();
          } catch {}
      };
    }, 'dsh-vidglean: tools');
  });

  ctx.inject(['webServer'], (sctx: any) => {
    sctx.effect(() => {
      const handler = createApiHandler(() => ctxRefRef.current);
      const disposer = sctx.webServer.register({ kind: 'prefix', path: API_PREFIX, handler });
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
      if (ctxRefRef.current === ctxProxy) ctxRefRef.current = prevRef;
    };
  }, 'dsh-vidglean: init');
}
