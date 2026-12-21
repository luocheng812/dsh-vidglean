/** dsh-vidglean — video learning assistant for Bilibili, YouTube and other yt-dlp sites. Host entry: wires state, tools and the local HTTP API into the DSH context; the implementation lives in host/. */
import * as store from './src/host/library/store.js';
import { settingsStore, ctxRefRef } from './src/host/runtime/state.js';
import { toolsFor } from './src/host/tools.js';
import { createApiHandler } from './src/host/http/router.js';
import { API_PREFIX } from './src/host/shared/constants.js';
import { VERSION } from './src/host/shared/version.js';
import { recoverJobs } from './src/host/runtime/jobs.js';

export const name = 'dsh-vidglean';
export const inject = ['tools'];
export { VERSION };

/**
 * Register the video_study tool, the /api/vidglean HTTP API and the initial data-root setup
 * against a DSH plugin context. Every registration is effect-scoped and unwinds on unload.
 */
export function apply(ctx) {
  const prevRef = ctxRefRef.current;
  ctxRefRef.current = ctx;
  const ai = { llm: null, agentDefaultModel: null };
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
    get(target, prop) {
      if (prop === 'llm') return ai.llm || target.llm;
      if (prop === 'agentDefaultModel') return ai.agentDefaultModel || target.agentDefaultModel;
      return target[prop];
    },
  });
  ctxRefRef.current = ctxProxy;

  ctx.inject(['tools'], (toolCtx) => {
    toolCtx.effect(() => {
      const disposers = toolsFor(ctxRefRef).map((tool) => toolCtx.tools.register(tool));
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
    recoverJobs().catch(() => {});
    settingsStore.ensureMigrated().catch(() => {});
    settingsStore.cleanupStaleTempCookies().catch(() => {});
    return () => {
      // Only drop the binding if nobody replaced it after us; the previous value is
      // `{current:null}` (or the prior proxy), never undefined.
      if (ctxRefRef.current === ctxProxy) ctxRefRef.current = prevRef;
    };
  }, 'dsh-vidglean: init');
}
