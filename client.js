/** dsh-vidglean (观笺) client: sidebar panel for multi-platform video learning & knowledge base. */
window.__ModuleLoader__.load({
  id: 'dsh-vidglean',
  factory(require) {
    // TypeScript resolves require('react') against the ambient 'react' module for hook typings.
    // `void require` keeps the contextual parameter live under noUnusedParameters.
    void require;
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useRef, useCallback } = React;

    const PANEL_ID = 'dsh-vidglean';
    const API = 'api/vidglean';

    const CSS = `
      .vg-root{display:flex;flex-direction:column;height:100%;min-height:0;box-sizing:border-box;font-family:inherit;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base)}
      .vg-head{padding:16px 20px 10px;border-bottom:1px solid var(--dsw-alias-border-l1)}
      .vg-title{margin:0;font-size:20px;font-weight:650;letter-spacing:.2px}
      .vg-sub{margin:4px 0 0;font-size:12px;opacity:.6}
      .vg-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
      .vg-input{flex:1;min-width:200px;padding:9px 11px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:inherit;font-size:13px;outline:none}
      .vg-input:focus{border-color:var(--dsw-alias-border-selected);outline:2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));outline-offset:1px}
      .vg-btn{padding:8px 14px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:inherit;font-size:13px;cursor:pointer;white-space:nowrap}
      .vg-btn:hover{border-color:var(--dsw-alias-border-selected)}
      .vg-btn:disabled{opacity:.45;cursor:default}
      .vg-btn-primary{background:var(--dsw-alias-button-primary-fill);border-color:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground);font-weight:600}
      .vg-btn-primary:hover{background:var(--dsw-alias-button-primary-hover);border-color:var(--dsw-alias-button-primary-hover)}
      .vg-btn-danger{background:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-label-primary-foreground);font-weight:600}
      .vg-btn-danger:hover{background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 85%, var(--dsw-alias-bg-base));border-color:color-mix(in srgb, var(--dsw-alias-state-error-primary) 85%, var(--dsw-alias-bg-base))}
      .vg-btn-delete{color:var(--dsw-alias-state-error-primary)}
      .vg-btn:focus-visible,.vg-pill:focus-visible,.vg-tab:focus-visible,.vg-filter-btn:focus-visible,.vg-seg-btn:focus-visible,.vg-subtab:focus-visible,.vg-link-btn:focus-visible,.vg-lib-open:focus-visible,.vg-ts:focus-visible,.vg-flash-toggle:focus-visible{outline:2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));outline-offset:2px}
      .vg-btn-sm{padding:4px 9px;font-size:12px;border-radius:6px}
      .vg-body{flex:1;min-height:0;display:flex;overflow:hidden}
      .vg-lib{width:260px;flex:none;border-right:1px solid var(--dsw-alias-border-l1);display:flex;flex-direction:column;overflow:hidden}
      .vg-lib-list{flex:1;overflow:auto;padding:8px}
      .vg-lib-empty{padding:20px 14px;font-size:12px;opacity:.55;line-height:1.7}
      .vg-lib-item{display:block;width:100%;text-align:left;border:1px solid transparent;background:transparent;border-radius:8px;padding:9px 10px;cursor:pointer;color:inherit;margin-bottom:4px}
      .vg-lib-item:hover{background:var(--dsw-alias-bg-layer-1)}
      .vg-lib-item.on{background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-border-selected)}
      .vg-lib-open{display:block;width:100%;margin:0;padding:0;border:0;border-radius:8px;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
      .vg-lib-t{font-size:13px;font-weight:600;line-height:1.4;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
      .vg-lib-m{margin-top:4px;font-size:11px;opacity:.55;display:flex;gap:6px;flex-wrap:wrap}
      .vg-badge{display:inline-block;padding:1px 6px;border-radius:999px;background:color-mix(in srgb, var(--dsw-alias-state-business-primary) 12%, transparent);color:var(--dsw-alias-state-business-primary);font-size:10px}
      .vg-main{flex:1;min-width:0;display:flex;flex-direction:column;overflow:hidden}
      .vg-tabs{display:flex;gap:2px;padding:6px 14px 0;border-bottom:1px solid var(--dsw-alias-border-l1);overflow-x:auto;flex:none}
      .vg-tab{border:none;background:transparent;color:inherit;opacity:.6;padding:8px 11px;font-size:13px;cursor:pointer;border-bottom:2px solid transparent;white-space:nowrap}
      .vg-tab.on{opacity:1;border-bottom-color:var(--dsw-alias-state-business-primary);font-weight:600}
      .vg-content{flex:1;overflow:auto;padding:18px 24px 40px}
      .vg-doc{max-width:860px;font-size:14px;line-height:1.8;word-break:break-word}
      .vg-doc h1,.vg-doc h2,.vg-doc h3{line-height:1.4;margin:1.2em 0 .5em}
      .vg-doc h2{font-size:18px;border-left:3px solid var(--dsw-alias-state-business-primary);padding-left:9px}
      .vg-doc h3{font-size:15px;color:var(--dsw-alias-state-business-primary)}
      .vg-doc p{margin:.5em 0}
      .vg-doc ul,.vg-doc ol{padding-left:22px;margin:.4em 0}
      .vg-doc li{margin:.28em 0}
      .vg-doc code{background:var(--dsw-alias-markdown-inline-code);padding:1px 5px;border-radius:4px;font-size:12px}
      .vg-doc a{color:var(--dsw-alias-link)}
      .vg-ts{display:inline-block;padding:0 5px;margin:0 1px;border-radius:4px;background:color-mix(in srgb, var(--dsw-alias-state-business-primary) 15%, transparent);color:var(--dsw-alias-state-business-primary);font-size:11px;font-family:ui-monospace,Consolas,monospace;cursor:pointer}
      .vg-ts-btn{border:none;line-height:inherit}
      .vg-muted{opacity:.55;font-size:12px}
      .vg-card{border:1px solid var(--dsw-alias-border-l1);border-radius:10px;padding:14px 16px;margin:10px 0;background:var(--dsw-alias-bg-layer-1)}
      .vg-meta{display:flex;gap:14px;flex-wrap:wrap;font-size:12px;opacity:.65;margin:6px 0 2px}
      .vg-hero{display:flex;gap:16px;align-items:flex-start;margin-bottom:14px}
      .vg-cover{width:168px;height:96px;object-fit:cover;border-radius:10px;flex:none;background:var(--dsw-alias-bg-module-platform)}
      .vg-h1{font-size:19px;font-weight:650;line-height:1.35;margin:0 0 6px;overflow-wrap:anywhere}
      .vg-chips{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0}
      .vg-chip{font-size:11px;padding:2px 8px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);opacity:.8}
      .vg-map{font-size:13px;line-height:1.7}
      .vg-map-branch{border-left:2px solid color-mix(in srgb, var(--dsw-alias-state-business-primary) 35%, transparent);margin:4px 0 4px 8px;padding-left:14px}
      .vg-map-node{display:flex;gap:7px;align-items:baseline;padding:2px 0;cursor:default}
      .vg-map-root{font-size:17px;font-weight:650;color:var(--dsw-alias-state-business-primary);padding:0 0 8px}
      .vg-map-leaf{opacity:.86;padding:2px 0}
      .vg-flash{border:1px solid var(--dsw-alias-border-l1);border-radius:12px;padding:18px;margin:12px 0;background:var(--dsw-alias-bg-layer-1);min-height:90px}
      .vg-flash-toggle{display:block;width:100%;margin:0;padding:0;border:0;border-radius:8px;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
      .vg-flash-q{display:block;font-size:15px;font-weight:600;line-height:1.55}
      .vg-flash-a{margin-top:12px;padding-top:10px;border-top:1px dashed var(--dsw-alias-border-l2);font-size:14px;line-height:1.7;color:var(--dsw-alias-state-success-secondary)}
      .vg-flash-tip{display:block;font-size:11px;opacity:.5;margin-top:8px}
      .vg-opt{padding:7px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:7px;margin:4px 0;font-size:13px}
      .vg-opt.ok{border-color:var(--dsw-alias-state-success-primary);background:color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent)}
      .vg-seg-btn:disabled{opacity:.5;cursor:default}
      .vg-seg{display:flex;gap:0;margin:4px 0}
      .vg-seg-btn{padding:4px 10px;border:1px solid var(--dsw-alias-border-l2);background:transparent;color:inherit;font-size:12px;cursor:pointer}
      .vg-seg-btn:first-child{border-radius:6px 0 0 6px}
      .vg-seg-btn:last-child{border-radius:0 6px 6px 0}
      .vg-seg-btn.on{background:var(--dsw-alias-button-primary-fill);border-color:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground)}
      .vg-log{margin-top:10px;max-height:150px;overflow:auto;font-family:ui-monospace,Consolas,monospace;font-size:11px;line-height:1.6;opacity:.7;white-space:pre-wrap}
      .vg-banner{padding:8px 12px;border-radius:8px;background:color-mix(in srgb, var(--dsw-alias-state-business-primary) 10%, transparent);border:1px solid color-mix(in srgb, var(--dsw-alias-state-business-primary) 30%, transparent);font-size:12px;margin:8px 0}
      .vg-banner.err{background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent);border-color:color-mix(in srgb, var(--dsw-alias-state-error-primary) 45%, transparent)}
      .vg-empty{padding:46px 20px;text-align:center;opacity:.55;font-size:13px;line-height:1.9}
      .vg-chat{max-width:820px}
      .vg-q{align-self:flex-end;background:var(--dsw-alias-state-business-primary);color:var(--dsw-alias-label-primary-foreground);border-radius:12px 12px 2px 12px;padding:8px 12px;margin:8px 0 8px auto;max-width:80%;width:fit-content;font-size:13px}
      .vg-a{background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:12px 12px 12px 2px;padding:10px 14px;margin:0 0 10px;font-size:13px;line-height:1.75;white-space:pre-wrap}
      .vg-askbar{display:flex;gap:8px;margin-top:12px}
      .vg-settings{max-width:620px}
      .vg-field{margin:14px 0}
      .vg-field label,.vg-field-label{display:block;font-size:13px;font-weight:600;margin-bottom:5px}
      .vg-field .vg-hint,.vg-hint{font-size:11px;opacity:.55;margin-top:4px;line-height:1.5}
      .vg-details summary{cursor:pointer;font-size:12px;opacity:.75}
      .vg-summary{font-size:13px}
      .vg-textarea{width:100%;box-sizing:border-box;min-height:70px;padding:8px 10px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:inherit;font-size:12px;font-family:ui-monospace,Consolas,monospace}
      .vg-sep{height:1px;background:var(--dsw-alias-border-l1);margin:14px 0}
      .vg-lib-head{padding:10px 10px 6px;display:flex;flex-direction:column;gap:6px;border-bottom:1px solid var(--dsw-alias-border-l1)}
      .vg-lib-filter{display:flex;gap:3px}
      .vg-filter-btn{flex:1;border:1px solid var(--dsw-alias-border-l2);background:transparent;color:inherit;font-size:11px;padding:3px 0;border-radius:6px;cursor:pointer;opacity:.7}
      .vg-filter-btn.on{background:var(--dsw-alias-button-primary-fill);border-color:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground);opacity:1}
      .vg-lib-search{font-size:12px;padding:5px 8px;min-width:0}
      .vg-lib-status{font-size:12px;padding:4px 6px;min-width:0}
      .vg-lib-count{font-size:10px;opacity:.6;display:flex;justify-content:space-between;align-items:center;gap:6px}
      .vg-link-btn{border:none;background:transparent;color:var(--dsw-alias-link);font-size:10px;cursor:pointer;text-decoration:underline;padding:0}
      .vg-lib-tags{display:flex;gap:4px;flex-wrap:wrap;margin-top:4px}
      .vg-tag{border:none;background:color-mix(in srgb, var(--dsw-alias-state-business-primary) 12%, transparent);color:var(--dsw-alias-link);font-size:10px;border-radius:999px;padding:1px 6px;cursor:pointer}
      .vg-tag.on{background:var(--dsw-alias-state-business-primary);color:var(--dsw-alias-label-primary-foreground)}
      .vg-collection-chip{background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 16%, transparent);color:var(--dsw-alias-label-secondary)}
      .vg-review-badge{background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 14%, transparent);color:var(--dsw-alias-label-secondary)}
      .vg-review-learning{background:color-mix(in srgb, var(--dsw-alias-state-business-primary) 14%, transparent);color:var(--dsw-alias-state-business-primary)}
      .vg-review-reviewed{background:color-mix(in srgb, var(--dsw-alias-state-success-primary) 14%, transparent);color:var(--dsw-alias-state-success-secondary)}
      .vg-review-mastered{background:color-mix(in srgb, var(--dsw-alias-state-success-primary) 24%, transparent);color:var(--dsw-alias-state-success-secondary)}
      .vg-kb-hits{border-top:1px dashed var(--dsw-alias-border-l1);padding:6px 0;max-height:180px;overflow:auto}
      .vg-kb-hit{display:block;width:100%;text-align:left;border:none;background:transparent;color:inherit;cursor:pointer;padding:4px 2px;border-radius:6px;font-size:11px}
      .vg-kb-hit:hover{background:var(--dsw-alias-bg-layer-1)}
      .vg-platform{display:inline-block;padding:0 5px;border-radius:4px;font-size:10px;font-weight:600;line-height:1.6}
      .vg-platform.bili{background:rgba(251,114,153,.16);color:#FB7299}
      .vg-platform.yt{background:rgba(255,0,0,.14);color:#ff5a5a}
      .vg-platform.gen{background:rgba(120,160,255,.16);color:#9db7ff}
      .vg-subtabs{display:flex;gap:4px;margin:12px 0 14px;border-bottom:1px solid var(--dsw-alias-border-l1);padding-bottom:0;flex-wrap:wrap}
      .vg-subtab{border:none;background:transparent;color:inherit;opacity:.62;padding:8px 14px;font-size:13px;cursor:pointer;border-bottom:2px solid transparent;margin-bottom:-1px}
      .vg-subtab:hover{opacity:1}
      .vg-subtab.on{opacity:1;border-bottom-color:var(--dsw-alias-state-business-primary);font-weight:600;color:var(--dsw-alias-state-business-primary)}
      .vg-sec-head h2.vg-sec-title{margin:0 0 4px;font-size:19px;font-weight:650}
      .vg-status-card{display:flex;gap:10px;align-items:center;padding:11px 13px;border-radius:10px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);margin-top:8px}
      .vg-status-card.ok{border-color:color-mix(in srgb, var(--dsw-alias-state-success-primary) 55%, transparent)}
      .vg-dot{width:8px;height:8px;border-radius:50%;background:var(--dsw-alias-state-warn-primary);flex:none}
      .vg-status-card.ok .vg-dot{background:var(--dsw-alias-state-success-primary)}
      .vg-status-title{font-size:13px;font-weight:600}
      .vg-qr-box{display:flex;gap:14px;align-items:flex-start;padding:12px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;margin:10px 0;background:var(--dsw-alias-bg-layer-1);flex-wrap:wrap}
      .vg-qr-box:focus-visible{outline:2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));outline-offset:2px}
      .vg-qr-img{background:#fff;padding:8px;border-radius:8px;width:200px;height:200px;flex:none}
      .vg-kv{background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:8px 10px}
      .vg-path{font-size:12px;word-break:break-all;background:transparent;padding:0}
      .vg-storage-row{display:flex;justify-content:space-between;gap:10px;padding:3px 0;font-size:12px}
      .vg-storage-name{font-weight:600}
      .vg-mono-lines{font-size:11px;line-height:1.8;font-family:ui-monospace,Consolas,monospace;opacity:.82;word-break:break-all}
      .vg-dep-list{font-size:12px;line-height:1.95}
      .vg-head-top{display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap}
      .vg-ver{font-size:11px;font-weight:500;opacity:.5;margin-left:6px;vertical-align:middle}
      .vg-pills{display:flex;gap:6px;flex-wrap:wrap;margin-top:2px}
      .vg-pill{font-size:11px;padding:4px 9px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);background:transparent;color:inherit;opacity:.66;cursor:pointer;white-space:nowrap}
      .vg-pill:hover{opacity:1;border-color:var(--dsw-alias-border-selected)}
      .vg-pill.ok{opacity:1;border-color:color-mix(in srgb, var(--dsw-alias-state-success-primary) 60%, transparent);color:var(--dsw-alias-state-success-secondary)}
      .vg-subtab-sub{font-size:10px;opacity:.55;margin-left:5px;font-weight:400}
      .vg-subtab.on .vg-subtab-sub{opacity:.75}
      .vg-progress{margin:4px 0 14px;padding:12px 14px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1)}
      .vg-progress-meta{display:flex;justify-content:space-between;align-items:baseline;gap:12px;margin-bottom:7px;font-size:12px}
      .vg-progress-phase{font-weight:600;color:var(--dsw-alias-label-primary)}
      .vg-progress-pct{font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-secondary)}
      .vg-progress-track{height:8px;border-radius:999px;background:var(--dsw-alias-bg-layer-2);overflow:hidden;position:relative}
      .vg-progress-fill{height:100%;border-radius:inherit;background:var(--dsw-alias-state-business-primary);transition:width .25s ease}
      .vg-progress-indeterminate .vg-progress-fill{width:35%;animation:vg-indeterminate 1.3s ease-in-out infinite}
      .vg-progress-sub{margin-top:6px;font-size:11px;opacity:.6}
      @keyframes vg-indeterminate{0%{transform:translateX(-100%)}100%{transform:translateX(300%)}}
      .vg-dialog-backdrop{position:fixed;inset:0;z-index:10000;display:flex;align-items:center;justify-content:center;padding:20px;background:var(--dsw-alias-bg-mask-1)}
      .vg-dialog{width:min(440px,100%);box-sizing:border-box;border-radius:14px;padding:18px 20px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l2);box-shadow:0 16px 48px var(--dsw-alias-bg-mask-1);color:var(--dsw-alias-label-primary)}
      .vg-dialog-title{margin:0 0 8px;font-size:16px;font-weight:650}
      .vg-dialog-desc{font-size:13px;line-height:1.7;color:var(--dsw-alias-label-secondary);white-space:pre-wrap;word-break:break-word}
      .vg-dialog-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:16px;flex-wrap:wrap}
      .vg-dialog-actions .vg-btn:focus-visible,.vg-dialog:focus-visible{outline:2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));outline-offset:2px}
      .vg-home{padding:14px 20px 34px;overflow:auto;flex:1;min-height:0}
      .vg-home-head{margin-bottom:10px}
      .vg-home-title{margin:0 0 4px;font-size:18px;font-weight:650}
      .vg-home-sub{margin:2px 0;font-size:13px;opacity:.62;line-height:1.7}
      .vg-stat-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(108px,1fr));gap:8px;margin:10px 0 16px}
      .vg-stat{padding:10px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1)}
      .vg-stat-n{font-size:20px;font-weight:650;line-height:1.2}
      .vg-stat-l{font-size:11px;opacity:.6;margin-top:2px}
      .vg-home-sec{margin:16px 0 0;padding-top:12px;border-top:1px solid var(--dsw-alias-border-l1)}
      .vg-home-sec-h{margin:0 0 4px;font-size:14px;font-weight:650}
      .vg-home-list{list-style:none;margin:8px 0 0;padding:0;display:flex;flex-direction:column;gap:6px}
      .vg-queue-item{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1);flex-wrap:wrap}
      .vg-queue-main{min-width:0;flex:1}
      .vg-queue-title{font-size:13px;font-weight:600;text-align:left;padding:0;border:0;background:none;color:inherit;cursor:pointer}
      .vg-queue-side{display:flex;align-items:center;gap:8px;flex:none}
      .vg-home-meta{display:flex;flex-wrap:wrap;gap:6px;font-size:11px;opacity:.65;margin-top:2px;align-items:center}
      .vg-recent-item{padding:6px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1)}
      .vg-concept{padding:8px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1)}
      .vg-concept-term{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
      .vg-concept-meaning{font-size:12px;opacity:.72;line-height:1.6;margin-top:2px;white-space:pre-wrap;word-break:break-word}
      .vg-concept-src{font-size:11px;padding:0;border:0;background:none;color:var(--dsw-alias-state-business-primary);cursor:pointer;text-align:left}
      .vg-home-more{margin-top:6px;padding:0;border:0;background:none;color:var(--dsw-alias-state-business-primary);cursor:pointer;font-size:12px}
      .vg-lib-home{font-size:11px;padding:0;border:0;background:none;color:var(--dsw-alias-state-business-primary);cursor:pointer;white-space:nowrap}
      .vg-player-bar{flex:none;padding:8px 24px 10px;border-bottom:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1)}
      .vg-player{display:block;max-height:220px;border-radius:8px;background:var(--dsw-alias-bg-base)}
      .vg-player-meta{display:flex;gap:8px;align-items:center;margin-top:4px;font-size:11px}
      .vg-player-time{font-family:ui-monospace,Consolas,monospace;color:var(--dsw-alias-state-business-primary)}
      .vg-link-btn .vg-home-more:focus-visible,.vg-queue-title:focus-visible,.vg-concept-src:focus-visible,.vg-lib-home:focus-visible{outline:2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));outline-offset:2px}
      @media (max-width: 900px){.vg-body{flex-direction:column}.vg-lib{width:100%;max-height:38vh;border-right:none;border-bottom:1px solid var(--dsw-alias-border-l1)}.vg-lib-list{max-height:28vh}.vg-main{min-height:0}.vg-content{padding:14px 14px 30px}}

      /* ---------------- visual refresh: layered surfaces, accent gradients, richer home ---------------- */
      .vg-root{background:color-mix(in srgb, var(--dsw-alias-bg-base) 94%, var(--dsw-alias-state-business-primary) 6%);line-height:1.55}
      .vg-head{position:relative;padding:18px 24px 12px;border-bottom:1px solid var(--dsw-alias-border-l1);background:linear-gradient(135deg,color-mix(in srgb,var(--dsw-alias-state-business-primary) 12%,var(--dsw-alias-bg-layer-1)),var(--dsw-alias-bg-layer-1) 62%)}
      .vg-head::after{content:"";position:absolute;left:0;right:0;bottom:-1px;height:2px;background:linear-gradient(90deg,var(--dsw-alias-state-business-primary),color-mix(in srgb,var(--dsw-alias-state-business-primary) 2%,transparent) 62%)}
      .vg-title{font-size:23px;font-weight:700;letter-spacing:.3px}
      .vg-ver{padding:1px 7px;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 12%,transparent);color:var(--dsw-alias-state-business-primary);font-size:10px;vertical-align:middle;opacity:1}
      .vg-sub{font-size:12px;opacity:.58;line-height:1.65;max-width:760px}
      .vg-head-top{align-items:center}
      .vg-pills{gap:7px}
      .vg-pill{padding:5px 11px;font-size:11px;border-radius:999px;background:var(--dsw-alias-bg-layer-1);opacity:.85;transition:border-color .15s ease,transform .15s ease}
      .vg-pill:hover{transform:translateY(-1px)}
      .vg-pill.ok{border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 58%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 10%,var(--dsw-alias-bg-layer-1))}
      .vg-head .vg-row{margin-top:12px!important;gap:7px}
      .vg-head .vg-input{min-height:36px;border-radius:10px;box-shadow:inset 0 1px 2px color-mix(in srgb,var(--dsw-alias-bg-mask-1) 18%,transparent)}
      .vg-btn{border-radius:9px;transition:border-color .15s ease,background .15s ease,transform .1s ease}
      .vg-btn:active{transform:translateY(1px)}
      .vg-btn-primary{background:linear-gradient(135deg,var(--dsw-alias-button-primary-fill),color-mix(in srgb,var(--dsw-alias-button-primary-fill) 78%,var(--dsw-alias-state-business-primary)));box-shadow:0 1px 4px color-mix(in srgb,var(--dsw-alias-bg-mask-1) 22%,transparent)}
      .vg-body{background:color-mix(in srgb,var(--dsw-alias-bg-base) 97%,var(--dsw-alias-state-business-primary) 3%)}
      .vg-lib{width:292px;background:var(--dsw-alias-bg-layer-1);border-right:1px solid var(--dsw-alias-border-l1)}
      .vg-lib-head{padding:12px 12px 8px;gap:8px;background:linear-gradient(180deg,color-mix(in srgb,var(--dsw-alias-state-business-primary) 5%,var(--dsw-alias-bg-layer-1)),var(--dsw-alias-bg-layer-1))}
      .vg-lib-head .vg-link-btn{font-size:11px}
      .vg-filter-btn{padding:4px 0;border-radius:8px;font-size:11px;transition:background .15s ease}
      .vg-filter-btn:hover{background:var(--dsw-alias-bg-layer-2);opacity:1}
      .vg-lib-list{padding:10px 10px 16px}
      .vg-lib-item{padding:11px 12px;margin-bottom:7px;border-radius:12px;border:1px solid transparent;transition:background .15s ease,border-color .15s ease,box-shadow .15s ease}
      .vg-lib-item:hover{background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-border-l1)}
      .vg-lib-item.on{background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 9%,var(--dsw-alias-bg-layer-1));border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 45%,transparent);box-shadow:inset 3px 0 0 var(--dsw-alias-state-business-primary)}
      .vg-lib-t{font-size:13px;font-weight:650;line-height:1.45}
      .vg-lib-m{gap:5px;opacity:.62;font-size:10px;margin-top:6px;line-height:1.7}
      .vg-badge{font-weight:500;letter-spacing:.1px}
      .vg-main{background:transparent}
      .vg-tabs{gap:4px;padding:10px 22px 0;background:var(--dsw-alias-bg-layer-1);border-bottom:1px solid var(--dsw-alias-border-l1)}
      .vg-tab{padding:8px 13px 10px;border-radius:9px 9px 0 0;font-size:13px;opacity:.62;transition:background .15s ease,opacity .15s ease}
      .vg-tab:hover{opacity:1;background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 6%,transparent)}
      .vg-tab.on{opacity:1;color:var(--dsw-alias-state-business-primary);border-bottom-color:var(--dsw-alias-state-business-primary);background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 8%,transparent)}
      .vg-content{padding:22px 28px 48px}
      .vg-player-bar{padding:10px 28px 12px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 80%,var(--dsw-alias-bg-base));border-bottom:1px solid var(--dsw-alias-border-l1)}
      .vg-player{max-height:260px;border-radius:12px;box-shadow:0 6px 22px color-mix(in srgb,var(--dsw-alias-bg-mask-1) 28%,transparent)}
      .vg-card{border-radius:14px;padding:16px 18px;box-shadow:0 1px 2px color-mix(in srgb,var(--dsw-alias-bg-mask-1) 10%,transparent)}
      .vg-home{padding:22px 28px 44px}
      .vg-home-hero{padding:20px 22px 18px;border-radius:18px;border:1px solid var(--dsw-alias-border-l1);background:linear-gradient(135deg,color-mix(in srgb,var(--dsw-alias-state-business-primary) 13%,var(--dsw-alias-bg-layer-1)),var(--dsw-alias-bg-layer-1) 58%,color-mix(in srgb,var(--dsw-alias-state-success-primary) 8%,var(--dsw-alias-bg-layer-1)));box-shadow:0 2px 10px color-mix(in srgb,var(--dsw-alias-bg-mask-1) 8%,transparent)}
      .vg-home-head{margin-bottom:14px}
      .vg-home-eyebrow{font-size:10px;font-weight:650;letter-spacing:.16em;text-transform:uppercase;color:var(--dsw-alias-state-business-primary);margin-bottom:4px}
      .vg-home-title{margin:0 0 6px;font-size:24px;font-weight:700;letter-spacing:.2px}
      .vg-home-sub{font-size:13px;opacity:.7;line-height:1.7;margin:2px 0}.vg-home-sub-dim{opacity:.6}
      .vg-home-review-activity{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:10px 0 0;font-size:12px;opacity:.85}.vg-home-review-bars{display:inline-flex;align-items:flex-end;gap:2px;height:16px;margin-left:2px}.vg-review-bar{display:block;width:5px;height:3px;border-radius:1px;background:var(--dsw-alias-border-l1)}.vg-review-bar-on{height:14px;background:var(--dsw-alias-state-success-primary)}
      .vg-stat-grid{grid-template-columns:repeat(auto-fit,minmax(118px,1fr));gap:10px;margin:4px 0 0}
      .vg-stat{position:relative;padding:12px 13px 11px;border-radius:13px;border:1px solid var(--dsw-alias-border-l1);background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 88%,transparent);transition:transform .15s ease,border-color .15s ease}
      .vg-stat:hover{transform:translateY(-2px);border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 40%,transparent)}
      .vg-stat-hot{border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 55%,transparent)}
      .vg-stat-ico{position:absolute;top:11px;right:11px;font-size:15px;opacity:.8}
      .vg-stat-n{font-size:26px;font-weight:700;line-height:1.15;font-variant-numeric:tabular-nums}
      .vg-stat-l{font-size:11px;opacity:.6;margin-top:1px}
      .vg-home-cols{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,1fr);gap:22px;margin-top:20px;align-items:start}
      .vg-home-sec{margin:0;padding:16px 18px;border:1px solid var(--dsw-alias-border-l1);border-radius:16px;background:var(--dsw-alias-bg-layer-1);box-shadow:0 1px 3px color-mix(in srgb,var(--dsw-alias-bg-mask-1) 7%,transparent)}
      .vg-home-sec-recent{margin-top:20px}
      .vg-home-sec-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:2px}
      .vg-home-sec-h{margin:0;font-size:15px;font-weight:700;letter-spacing:.2px}
      .vg-home-sec-n{font-size:11px;font-weight:600;padding:1px 8px;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 12%,transparent);color:var(--dsw-alias-state-business-primary);font-variant-numeric:tabular-nums}
      .vg-home-list{gap:8px;margin-top:10px}
      .vg-queue-item{gap:12px;padding:10px 12px;border-radius:12px;border:1px solid var(--dsw-alias-border-l1);background:color-mix(in srgb,var(--dsw-alias-bg-base) 55%,var(--dsw-alias-bg-layer-1));transition:border-color .15s ease,background .15s ease}
      .vg-queue-item:hover{border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 35%,transparent);background:var(--dsw-alias-bg-layer-2)}
      .vg-queue-idx{flex:none;width:22px;height:22px;border-radius:999px;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;color:var(--dsw-alias-state-business-primary);background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 12%,transparent)}
      .vg-queue-title{font-size:13px;font-weight:650;line-height:1.45}
      .vg-queue-title:hover{text-decoration:underline}
      .vg-queue-side{gap:7px}
      .vg-home-meta{gap:7px;opacity:.62;margin-top:5px}
      .vg-reason-new{background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 14%,transparent);color:var(--dsw-alias-state-success-secondary)}
      .vg-reason-due{background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 16%,transparent);color:var(--dsw-alias-label-secondary)}
      .vg-reason-stale{background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 12%,transparent);color:var(--dsw-alias-state-error-primary)}
      .vg-concept-list{list-style:none;margin:10px 0 0;padding:0;display:flex;flex-direction:column;gap:7px;max-height:520px;overflow:auto}
      .vg-concept{padding:9px 11px;border-radius:11px;border:1px solid var(--dsw-alias-border-l1);background:color-mix(in srgb,var(--dsw-alias-bg-base) 55%,var(--dsw-alias-bg-layer-1));transition:border-color .15s ease}
      .vg-concept:hover{border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 35%,transparent)}
      .vg-concept-term{gap:7px}
      .vg-concept-term strong{font-size:13px;color:var(--dsw-alias-state-business-primary)}
      .vg-badge-credit{background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 15%,transparent);color:var(--dsw-alias-state-success-secondary)}
      .vg-concept-meaning{opacity:.72;font-size:12px;line-height:1.65;margin-top:3px}
      .vg-concept-src{font-size:11px;margin-top:5px;text-decoration:none;opacity:.85}
      .vg-concept-src:hover{text-decoration:underline;opacity:1}
      .vg-home-more{margin:10px 0 0;font-size:12px;font-weight:600}
      .vg-recent-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px}
      .vg-recent-item{padding:11px 13px;border-radius:12px;border:1px solid var(--dsw-alias-border-l1);background:color-mix(in srgb,var(--dsw-alias-bg-base) 55%,var(--dsw-alias-bg-layer-1));transition:border-color .15s ease,transform .15s ease}
      .vg-recent-item:hover{border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 35%,transparent);transform:translateY(-1px)}
      .vg-yt-chrome{padding:12px 14px;border-radius:12px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-business-primary) 42%,transparent);background:linear-gradient(135deg,color-mix(in srgb,var(--dsw-alias-state-business-primary) 10%,var(--dsw-alias-bg-layer-1)),var(--dsw-alias-bg-layer-1))}
      .vg-yt-chrome-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:13px}
      .vg-focus-ring,.vg-lib-open:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}
      .vg-status-card{border-radius:12px;background:var(--dsw-alias-bg-layer-1)}
      .vg-empty{padding:56px 24px;opacity:.6;background:linear-gradient(135deg,color-mix(in srgb,var(--dsw-alias-state-business-primary) 7%,var(--dsw-alias-bg-layer-1)),var(--dsw-alias-bg-layer-1));border:1px dashed var(--dsw-alias-border-l2);border-radius:16px}
      .vg-settings-pane{max-width:680px}
      .vg-doc{max-width:900px}
      *{scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--dsw-alias-label-primary) 22%,transparent) transparent}
      @media (max-width:1120px){.vg-home-cols{grid-template-columns:1fr}.vg-lib{width:250px}}
      @media (max-width: 900px){.vg-head{padding:14px 14px 10px}.vg-content{padding:16px 14px 32px}.vg-home{padding:16px 14px 30px}.vg-home-hero{padding:16px}.vg-home-title{font-size:20px}.vg-content{padding:14px 14px 30px}}
      .vg-kb{--kb-ink:var(--dsw-alias-state-business-primary);--kb-ink-soft:color-mix(in srgb,var(--dsw-alias-state-business-primary) 10%,transparent);--kb-line:var(--dsw-alias-border-l1);display:flex;flex-direction:column;height:100%;min-height:0;overflow:auto;padding:26px 32px 54px;gap:16px;box-sizing:border-box;background:radial-gradient(1100px 420px at 12% -8%,color-mix(in srgb,var(--dsw-alias-state-business-primary) 13%,transparent),transparent 70%),radial-gradient(800px 300px at 95% 0%,color-mix(in srgb,var(--dsw-alias-trajectory-accent) 8%,transparent),transparent 70%),var(--dsw-alias-bg-base)}
      .vg-kb *{box-sizing:border-box}
      .vg-kb>*{flex-shrink:0}
      .vg-kb-hero{display:flex;justify-content:space-between;align-items:flex-start;gap:18px;flex-wrap:wrap;padding:24px 26px 22px;border:1px solid var(--kb-line);border-radius:var(--dsw-radius-xl,20px);background:linear-gradient(135deg,color-mix(in srgb,var(--dsw-alias-bg-layer-1) 92%,var(--dsw-alias-state-business-primary) 8%),var(--dsw-alias-bg-layer-1) 62%);box-shadow:0 8px 28px color-mix(in srgb,var(--dsw-alias-label-primary) 5%,transparent);position:relative;overflow:hidden}
      .vg-kb-hero::after{content:'';position:absolute;inset:0 auto 0 0;width:4px;background:linear-gradient(180deg,var(--kb-ink),color-mix(in srgb,var(--dsw-alias-trajectory-accent) 70%,transparent));opacity:.85}
      .vg-kb-hero-main{min-width:300px;flex:1}
      .vg-kb-brand{display:flex;align-items:center;gap:13px}
      .vg-kb-logo{display:inline-flex;align-items:center;justify-content:center;width:46px;height:46px;flex:none;border-radius:14px;color:var(--dsw-alias-label-primary-foreground);background:linear-gradient(140deg,var(--dsw-alias-state-business-primary),color-mix(in srgb,var(--dsw-alias-trajectory-accent) 76%,var(--dsw-alias-state-business-primary)));box-shadow:0 4px 14px color-mix(in srgb,var(--dsw-alias-state-business-primary) 32%,transparent)}
      .vg-kb-eyebrow{font-size:10.5px;letter-spacing:.14em;text-transform:uppercase;color:var(--kb-ink);font-weight:650;line-height:1.5}
      .vg-kb-title{margin:0;font-size:27px;line-height:1.22;font-weight:680;letter-spacing:-.01em}
      .vg-kb-sub{margin:10px 0 12px;font-size:13px;line-height:1.75;color:var(--dsw-alias-label-secondary);max-width:660px}
      .vg-kb-statusrow{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
      .vg-kb-hero-actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding-top:4px}
      .vg-kb-hero-actions .vg-btn{display:inline-flex;align-items:center;gap:6px}
      .vg-kb-hero-actions .vg-btn-sm{padding:7px 11px;border-radius:9px}
      .vg-kb-hero-actions .vg-btn-primary{padding:8px 14px;border-radius:9px}
      .vg-kb-back{color:var(--dsw-alias-label-secondary)}
      .vg-kb-refresh{padding:7px 9px!important}
      .vg-kb-pill{display:inline-flex;align-items:center;gap:6px;padding:4px 11px;border-radius:999px;font-size:11.5px;font-weight:600;border:1px solid transparent;letter-spacing:.01em}
      .vg-kb-pill::before{content:'';width:6px;height:6px;border-radius:50%;background:currentColor;box-shadow:0 0 0 3px color-mix(in srgb,currentColor 22%,transparent)}
      .vg-kb-pill-ok{color:var(--dsw-alias-state-success-primary);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 12%,transparent)}
      .vg-kb-pill-err{color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 12%,transparent)}
      .vg-kb-pill-wait{color:var(--dsw-alias-state-warn-primary);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 14%,transparent)}
      .vg-kb-pill-off{color:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-secondary));background:color-mix(in srgb,var(--dsw-alias-label-secondary) 12%,transparent)}
      .vg-kb-chip{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;font-size:10.5px;line-height:1.75;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);white-space:nowrap;background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 60%,transparent)}
      .vg-kb-chip-warn{color:var(--dsw-alias-state-warn-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 40%,transparent)}
      .vg-kb-chip-sem{color:var(--kb-ink);border-color:color-mix(in srgb,var(--kb-ink) 30%,transparent);background:var(--kb-ink-soft)}
      .vg-kb-chip-lex{color:var(--dsw-alias-label-secondary)}
      .vg-kb-ico{flex:none;display:inline-block;vertical-align:-.15em}
      .vg-kb-stats{display:grid;grid-template-columns:minmax(0,1fr) 210px;gap:10px;align-items:stretch}
      .vg-kb-stat-grid{display:grid;grid-template-columns:repeat(5,minmax(90px,1fr));gap:10px}
      .vg-kb-stat{display:flex;gap:9px;align-items:flex-start;padding:13px 13px 12px;border:1px solid var(--kb-line);border-radius:14px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 88%,transparent);background-image:linear-gradient(180deg,color-mix(in srgb,var(--dsw-alias-state-business-primary) 5%,transparent),transparent)}
      .vg-kb-stat-ico{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;margin-top:2px;flex:none;border-radius:8px;color:var(--kb-ink);background:var(--kb-ink-soft)}
      .vg-kb-stat-body{min-width:0}
      .vg-kb-stat-v{font-size:22px;font-weight:680;line-height:1.18;letter-spacing:-.01em;font-variant-numeric:tabular-nums}
      .vg-kb-stat-l{font-size:11px;color:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-secondary));margin-top:2px;white-space:nowrap}
      .vg-kb-cover{display:flex;flex-direction:column;justify-content:center;gap:7px;padding:12px 14px;border:1px solid var(--kb-line);border-radius:14px;background:var(--dsw-alias-bg-layer-1)}
      .vg-kb-cover-label{font-size:11px;color:var(--dsw-alias-label-secondary);font-weight:600;letter-spacing:.02em}
      .vg-kb-meter{height:6px;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-label-primary) 9%,transparent);overflow:hidden}
      .vg-kb-meter-fill{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,var(--dsw-alias-state-success-primary),var(--kb-ink))}
      .vg-kb-cover-pct{font-size:20px;font-weight:680;line-height:1.1;font-variant-numeric:tabular-nums;color:var(--dsw-alias-state-success-primary)}
      .vg-kb-cover .vg-kb-chip-warn{align-self:flex-start;white-space:normal}
      .vg-kb-tabs{display:flex;gap:6px;padding:5px;border:1px solid var(--kb-line);border-radius:14px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 72%,transparent);align-self:flex-start;max-width:100%;overflow-x:auto}
      .vg-kb-tab{display:inline-flex;align-items:center;gap:6px;padding:7px 16px;border:1px solid transparent;border-radius:10px;background:none;color:var(--dsw-alias-label-secondary);font-size:13px;cursor:pointer;white-space:nowrap;transition:background .15s,color .15s}
      .vg-kb-tab:hover{color:var(--dsw-alias-label-primary);background:color-mix(in srgb,var(--dsw-alias-label-primary) 6%,transparent)}
      .vg-kb-tab.on{color:var(--dsw-alias-label-primary);font-weight:650;background:var(--dsw-alias-bg-layer-1);border-color:var(--kb-line);box-shadow:0 1px 4px color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent)}
      .vg-kb-tab.on .vg-kb-ico{color:var(--kb-ink)}
      .vg-kb-tab:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}
      .vg-kb-panel{display:flex;flex-direction:column;gap:12px;min-height:120px}
      .vg-kb-pane{display:flex;flex-direction:column;gap:14px}
      .vg-kb-pane-desc{margin:0;font-size:13px;line-height:1.7;color:var(--dsw-alias-label-secondary)}
      .vg-kb-searchbox{display:flex;gap:8px;align-items:stretch}
      .vg-kb-searchwrap{flex:1;min-width:0;position:relative;display:flex}
      .vg-kb-search-ico{position:absolute;left:14px;top:50%;transform:translateY(-50%);color:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-secondary));display:inline-flex;pointer-events:none}
      .vg-kb-input{flex:1;width:100%;min-width:0;padding:13px 14px 13px 40px;font-size:14px;border-radius:13px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);transition:border-color .15s,box-shadow .15s}
      .vg-kb-input:focus{border-color:var(--kb-ink);box-shadow:0 0 0 3px var(--kb-ink-soft);outline:none}
      .vg-kb-go{padding:11px 22px;border-radius:13px;font-weight:600;font-size:13.5px}
      .vg-kb-modes{display:flex;gap:12px;align-items:center;flex-wrap:wrap}
      .vg-kb-seg{display:inline-flex;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;overflow:hidden;background:var(--dsw-alias-bg-layer-1);padding:2px;gap:2px}
      .vg-kb-segbtn{padding:5px 14px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:12px;cursor:pointer}
      .vg-kb-segbtn:hover{color:var(--dsw-alias-label-primary)}
      .vg-kb-segbtn.on{background:var(--kb-ink);color:var(--dsw-alias-label-primary-foreground);font-weight:600}
      .vg-kb-segbtn:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:-2px}
      .vg-kb-filters{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
      .vg-kb-filter-select{font-size:12px;padding:5px 8px;border-radius:9px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:inherit;min-width:0}
      .vg-kb-filter-btn{padding:4px 11px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:12px;cursor:pointer}
      .vg-kb-filter-btn:hover{color:var(--dsw-alias-label-primary)}
      .vg-kb-filter-btn.on{background:var(--kb-ink);color:var(--dsw-alias-label-primary-foreground);font-weight:600}
      .vg-kb-filter-btn:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:-2px}
      .vg-kb-filter-clear{font-size:12px}
      .vg-kb-ask-live{display:flex;flex-direction:column;gap:4px}
      .vg-kb-ask-actions{display:flex;gap:8px}
      .vg-kb-hint{font-size:12px;line-height:1.7;color:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-secondary))}
      .vg-kb-hint-block{margin-top:8px}
      .vg-kb-results{display:flex;flex-direction:column;gap:10px}
      .vg-kb-results-head{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-secondary);padding:2px 2px 0}
      .vg-kb-hit{display:flex;gap:12px;padding:15px 16px 13px;border:1px solid var(--kb-line);border-radius:15px;background:var(--dsw-alias-bg-layer-1);transition:border-color .15s,box-shadow .15s,transform .15s}
      .vg-kb-hit:hover{border-color:color-mix(in srgb,var(--kb-ink) 42%,var(--dsw-alias-border-l2));box-shadow:0 6px 20px color-mix(in srgb,var(--dsw-alias-label-primary) 7%,transparent);transform:translateY(-1px)}
      .vg-kb-hit-rank{flex:none;width:26px;padding-top:2px;font-family:ui-monospace,Consolas,monospace;font-size:12px;font-weight:600;color:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-secondary));text-align:right;font-variant-numeric:tabular-nums;opacity:.7}
      .vg-kb-hit-body{flex:1;min-width:0;display:flex;flex-direction:column;gap:7px}
      .vg-kb-hit-head{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
      .vg-kb-kind{padding:2px 8px;border-radius:6px;font-size:10px;font-weight:650;letter-spacing:.02em;background:var(--kb-ink-soft);color:var(--kb-ink);white-space:nowrap}
      .vg-kb-kind-concept{background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 14%,transparent);color:var(--dsw-alias-state-success-primary)}
      .vg-kb-kind-quiz{background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 16%,transparent);color:var(--dsw-alias-state-warn-primary)}
      .vg-kb-kind-card{background:color-mix(in srgb,var(--dsw-alias-trajectory-accent,var(--dsw-alias-state-business-primary)) 15%,transparent);color:var(--dsw-alias-trajectory-accent,var(--dsw-alias-state-business-primary))}
      .vg-kb-kind-transcript{background:color-mix(in srgb,var(--dsw-alias-label-secondary) 14%,transparent);color:var(--dsw-alias-label-secondary)}
      .vg-kb-hit-title{padding:0;border:0;background:none;color:var(--dsw-alias-state-business-primary);font-size:13px;font-weight:650;cursor:pointer;text-align:left;line-height:1.45}
      .vg-kb-hit-title:hover{text-decoration:underline}
      .vg-kb-hit-title:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px;border-radius:4px}
      .vg-kb-hit-time{display:inline-flex;align-items:center;gap:4px;font-family:ui-monospace,Consolas,monospace;font-size:11px;color:var(--kb-ink);background:var(--kb-ink-soft);padding:2px 7px;border-radius:6px;font-variant-numeric:tabular-nums}
      .vg-kb-hit-text{margin:0;font-size:13.5px;line-height:1.78;white-space:pre-wrap;word-break:break-word;color:var(--dsw-alias-label-primary)}
      .vg-kb-hit-foot{display:flex;gap:6px;align-items:center;flex-wrap:wrap;padding-top:2px}
      .vg-kb-hit-meter{width:70px;height:4px;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-label-primary) 9%,transparent);overflow:hidden}
      .vg-kb-hit-meter-fill{display:block;height:100%;border-radius:999px;background:var(--kb-ink);opacity:.8}
      .vg-kb-open{margin-left:auto;display:inline-flex;align-items:center;gap:5px;border-radius:8px}
      .vg-kb-open:hover{border-color:var(--kb-ink);color:var(--kb-ink)}
      .vg-kb-empty{padding:40px 22px;text-align:center;border:1px dashed color-mix(in srgb,var(--kb-ink) 34%,var(--dsw-alias-border-l2));border-radius:18px;background:linear-gradient(180deg,color-mix(in srgb,var(--kb-ink) 6%,var(--dsw-alias-bg-layer-1)),var(--dsw-alias-bg-layer-1));display:flex;flex-direction:column;gap:8px;align-items:center}
      .vg-kb-empty-slim{padding:24px}
      .vg-kb-empty-ico{display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;margin-bottom:4px;border-radius:13px;color:var(--kb-ink);background:var(--kb-ink-soft)}
      .vg-kb-empty-title{font-size:15.5px;font-weight:650}
      .vg-kb-samples{display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-top:6px;align-items:center}
      .vg-kb-samples-label{font-size:11px;color:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-secondary));letter-spacing:.04em}
      .vg-kb-sample{padding:5px 13px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font-size:12px;cursor:pointer;transition:border-color .15s,color .15s,background .15s}
      .vg-kb-sample:hover{border-color:var(--kb-ink);color:var(--kb-ink);background:var(--kb-ink-soft)}
      .vg-kb-sample:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}
      .vg-kb-none{padding:22px;text-align:center;border:1px dashed var(--dsw-alias-border-l2);border-radius:14px;display:flex;flex-direction:column;gap:8px;align-items:center}
      .vg-kb-none-title{font-weight:600;font-size:14px}
      .vg-kb-answer{padding:0;border:1px solid var(--kb-line);border-radius:16px;background:var(--dsw-alias-bg-layer-1);display:flex;flex-direction:column;overflow:hidden}
      .vg-kb-answer-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:11px 18px;border-bottom:1px solid var(--kb-line);background:color-mix(in srgb,var(--kb-ink) 5%,var(--dsw-alias-bg-layer-1))}
      .vg-kb-answer-badge{display:inline-flex;align-items:center;gap:5px;font-size:11px;font-weight:650;letter-spacing:.05em;text-transform:uppercase;color:var(--kb-ink)}
      .vg-kb-answer-text{padding:16px 18px 4px;white-space:pre-wrap;font-size:14px;line-height:1.85}
      .vg-kb-answer-p{margin:0 0 12px}
      .vg-kb-cites,.vg-kb-sources{display:flex;flex-direction:column;gap:6px;border-top:1px dashed var(--dsw-alias-border-l2);padding:12px 18px 14px;margin:0}
      .vg-kb-cites-title{font-size:11px;font-weight:650;color:var(--dsw-alias-label-secondary);letter-spacing:.04em}
      .vg-kb-cite{display:flex;gap:9px;align-items:flex-start;text-align:left;padding:8px 10px;border:1px solid var(--kb-line);border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-layer-1)) 75%,transparent);color:inherit;font-size:12px;line-height:1.6;cursor:pointer;transition:border-color .15s,background .15s}
      .vg-kb-cite:hover{border-color:var(--kb-ink);background:var(--kb-ink-soft)}
      .vg-kb-cite:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}
      .vg-kb-cite-n{flex:none;min-width:22px;height:20px;display:inline-flex;align-items:center;justify-content:center;border-radius:6px;background:var(--kb-ink);color:var(--dsw-alias-label-primary-foreground);font-size:10.5px;font-weight:650}
      .vg-kb-cite-time{flex:none;font-family:ui-monospace,Consolas,monospace;font-size:11px;color:var(--kb-ink);padding-top:2px}
      .vg-kb-cite-body{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}
      .vg-kb-cite-title{font-weight:650;color:var(--dsw-alias-label-primary);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%}
      .vg-kb-cite-quote{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.6}
      .vg-kb-cite-inline{display:inline-flex;align-items:center;padding:0 6px;margin:0 2px;height:20px;border-radius:6px;border:1px solid color-mix(in srgb,var(--kb-ink) 32%,transparent);background:var(--kb-ink-soft);color:var(--kb-ink);font-size:11px;font-weight:650;font-family:ui-monospace,Consolas,monospace;cursor:pointer;white-space:nowrap;vertical-align:baseline}
      .vg-kb-cite-inline:hover{background:var(--kb-ink);color:var(--dsw-alias-label-primary-foreground)}
      .vg-kb-source{display:flex;gap:9px;align-items:flex-start}
      .vg-kb-source-n{flex:none;padding:2px 7px;border-radius:6px;background:color-mix(in srgb,var(--dsw-alias-label-secondary) 12%,transparent);color:var(--dsw-alias-label-secondary);font-size:11px;font-weight:600;font-family:ui-monospace,Consolas,monospace}
      .vg-kb-source-body{display:flex;flex-direction:column;gap:2px;min-width:0;align-items:flex-start}
      .vg-kb-source-body .vg-kb-hit-title{font-size:12.5px}
      .vg-kb-card{border:1px solid var(--kb-line);border-radius:16px;padding:18px 20px;background:var(--dsw-alias-bg-layer-1);display:flex;flex-direction:column;gap:11px}
      .vg-kb-card-head{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
      .vg-kb-card-title{margin:0;font-size:15px;font-weight:650;display:flex;align-items:center;gap:7px}
      .vg-kb-paths{margin:0;display:flex;flex-direction:column;gap:5px}
      .vg-kb-path-row{display:grid;grid-template-columns:minmax(130px,190px) 1fr;gap:10px;align-items:center;padding:7px 10px;border-radius:9px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-layer-1)) 70%,transparent)}
      .vg-kb-path-label{margin:0;font-size:12px;color:var(--dsw-alias-label-secondary)}
      .vg-kb-path-value{margin:0;min-width:0;font-size:12px;word-break:break-all;font-family:ui-monospace,Consolas,monospace;color:var(--dsw-alias-label-primary)}
      .vg-kb-path-value code{background:var(--dsw-alias-markdown-inline-code);padding:2px 6px;border-radius:5px;font-size:11.5px}
      .vg-kb-pipeline{margin:0;padding:0;list-style:none;font-size:12.5px;line-height:1.7;color:var(--dsw-alias-label-secondary);display:flex;flex-direction:column;gap:6px}
      .vg-kb-pipeline li{display:flex;gap:9px;align-items:flex-start}
      .vg-kb-step-n{flex:none;display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;margin-top:1px;border-radius:50%;background:var(--kb-ink-soft);color:var(--kb-ink);font-size:10.5px;font-weight:650}
      .vg-kb-table-wrap{overflow-x:auto;border:1px solid var(--kb-line);border-radius:12px}
      .vg-kb-table{width:100%;border-collapse:collapse;font-size:12px}
      .vg-kb-table th{text-align:left;font-weight:600;color:var(--dsw-alias-label-secondary);padding:8px 10px;border-bottom:1px solid var(--kb-line);white-space:nowrap;background:color-mix(in srgb,var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-layer-1)) 60%,transparent)}
      .vg-kb-table td{padding:8px 10px;border-bottom:1px solid var(--kb-line);vertical-align:top}
      .vg-kb-table tr:last-child td{border-bottom:0}
      .vg-kb-td-title{font-weight:600;max-width:330px;word-break:break-word}
      .vg-kb-td-model{font-family:ui-monospace,Consolas,monospace;font-size:11px;white-space:nowrap}
      .vg-kb-row-warn td{background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 6%,transparent)}
      .vg-kb-form{display:flex;flex-direction:column;gap:11px}
      .vg-kb-field{display:flex;flex-direction:column;gap:4px}
      .vg-kb-field-label{font-size:12px;color:var(--dsw-alias-label-secondary)}
      .vg-kb-field .vg-input{width:100%;box-sizing:border-box;padding:9px 11px;font-size:13px;border-radius:9px}
      .vg-btn-kb{border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 35%,transparent)}
      .vg-content-kb{padding:0;display:flex;flex-direction:column}
      .vg-content-kb>.vg-kb{flex:1;height:auto;min-height:0}
      .vg-kb-enter{margin-top:14px;align-self:flex-start}
      .vg-job-history{margin-top:16px;border-top:1px solid color-mix(in srgb,var(--dsw-alias-label-secondary) 18%, transparent);padding-top:12px}
      .vg-job-history-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px}
      .vg-job-history-title{font-size:13px;font-weight:600}
      .vg-job-history-actions{display:flex;gap:6px}
      .vg-job-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}
      .vg-job-item{padding:8px 10px;border:1px solid color-mix(in srgb,var(--dsw-alias-label-secondary) 18%, transparent);border-radius:8px;font-size:12px}
      .vg-job-item-main{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
      .vg-job-action{font-weight:600}
      .vg-job-state{padding:1px 7px;border-radius:999px;font-size:11px;border:1px solid color-mix(in srgb,var(--dsw-alias-label-secondary) 30%, transparent)}
      .vg-job-state-done{color:var(--dsw-alias-state-business-primary)}
      .vg-job-state-error,.vg-job-state-interrupted{color:var(--dsw-alias-state-error-primary)}
      .vg-job-when{margin-left:auto;opacity:.65}
      .vg-job-target{margin-top:3px;opacity:.8;word-break:break-all}
      .vg-job-error{margin-top:3px;color:var(--dsw-alias-state-error-primary);word-break:break-all}
      .vg-job-details{margin-top:4px}
      .vg-job-details summary{cursor:pointer;opacity:.7}
      @media (max-width: 1120px){.vg-kb-stats{grid-template-columns:1fr}.vg-kb-stat-grid{grid-template-columns:repeat(5,minmax(80px,1fr))}.vg-kb-cover{flex-direction:row;align-items:center;flex-wrap:wrap}.vg-kb-meter{flex:1;min-width:120px}}
      @media (max-width: 980px){.vg-kb{padding:16px 14px 32px}.vg-kb-stat-grid{grid-template-columns:repeat(2,minmax(90px,1fr))}.vg-kb-path-row{grid-template-columns:1fr}.vg-kb-hero{padding:18px 16px}}
    `;

    /* ---------------- i18n zh dictionary (every user-visible Chinese string lives here) ---------------- */
    const ZH = {
      'app.title': '观笺',
      'app.subtitle': 'B 站 / YouTube · 视频音频下载 · 字幕或本机语音转写 · AI 总结 · 知识点 · 思维导图 · 闪卡 · 自测 · 带时间戳追问',
      'app.filteredOut': '当前视频不在左侧筛选结果中。 ',
      'app.backToAll': '回到全部',
      'app.emptyLine1': '把 B 站或 YouTube 视频变成可学习、可复习的笔记。',
      'app.emptyLine2': '粘贴链接 → 一键学习 → 总结 / 知识点 / 思维导图 / 闪卡 / 自测 / 追问。',
      'header.biliTitle': '打开 B 站登录设置',
      'header.biliStatus': '● B 站：{status}',
      'header.notLoggedIn': '未登录',
      'header.biliExpired': '登录已失效',
      'header.biliSignedIn': '已登录 {name}',
      'header.youtubeTitle': '打开 YouTube 设置',
      'header.youtubeStatus': '● YouTube：{status}',
      'header.youtubeConfigured': '已配置 cookies',
      'header.youtubeNotConfigured': '免登录可学',
      'header.backToLibrary': '← 返回资料库',
      'header.settingsHint': '设置仅影响新任务；正在运行的任务继续用开始时的配置。',
      'header.urlPlaceholder': '粘贴 B 站 / YouTube 链接，或任意 yt-dlp 支持的站点 URL（Vimeo、TED 等）...',
      'header.processing': '处理中...',
      'header.learn': '一键学习',
      'header.urlAria': '视频链接',
      'header.ingestOnlyTitle': '只下载/转写，不调用模型',
      'header.ingestOnly': '仅转写',
      'header.settingsAria': '打开设置',
      'header.settings': '⚙ 设置',
      'header.exportPackTitle': '导出只读知识包（文本 + manifest，不含媒体/Cookie）',
      'header.packing': '打包中…',
      'header.exportPack': '导出知识包',
      'header.busyBanner': '⏳ {busy}  点击这里查看实时日志',
      'header.view': '查看',
      'common.close': '关闭',
      'common.cancel': '取消',
      'common.delete': '删除',
      'list.separator': '、',
      'library.title': '我的资料库（{n}）',
      'library.platformFilterAria': '按平台筛选资料库',
      'library.filter.all': '全部',
      'library.filter.bilibili': 'B 站',
      'library.filter.youtube': 'YouTube',
      'library.filter.generic': '其他站点',
      'library.statusFilterAria': '按学习状态筛选',
      'library.status.any': '全部状态',
      'library.status.done': '已学完',
      'library.status.pending': '待生成',
      'library.status.untranscribed': '未转写',
      'library.status.failed': '失败',
      'library.searchPlaceholder': '搜索标题 / 作者 / 视频 ID...',
      'library.searchAria': '搜索资料库',
      'library.searchTitle': '不只是标题：搜总结、笔记、概念与转写正文',
      'library.searchBody': '搜正文',
      'library.showing': '显示 {shown} / 共 {total} 条',
      'library.clearFilters': '清除全部筛选',
      'library.kbSearchSummary': '全库正文搜索「{q}」：{n} 条命中 ',
      'library.clear': '清除',
      'library.emptyTitle': '还没有学习记录。',
      'library.invalidMeta': 'meta 损坏',
      'library.invalidMetaTitle': 'meta.json 无法解析，条目已按目录名占位显示；修复或删除该目录后刷新',
      'library.emptyHint': '在上方粘贴 B 站或 YouTube 链接，点「一键学习」。',
      'library.noMatches': '没有符合条件的视频。',
      'library.favoriteTitle': '已收藏',
      'library.badge.summary': '总结',
      'library.badge.notes': '笔记',
      'tabs.overview': '概览',
      'tabs.summary': 'AI 总结',
      'tabs.notes': '知识点',
      'tabs.mindmap': '思维导图',
      'tabs.cards': '闪卡',
      'tabs.quiz': '自测',
      'tabs.transcript': '原文',
      'tabs.ask': '追问',
      'tabs.progress': '进度',
      'tabs.studyAria': '学习视图',
      'dialog.defaultTitle': '确认操作',
      'dialog.defaultConfirm': '确认',
      'dialog.defaultCancel': '取消',
      'platform.youtube': 'YouTube',
      'platform.bilibili': 'B站',
      'platform.otherSite': '其他站点',
      'platform.other': '其他',
      'overview.pick': '从左侧选择一个视频，或粘贴 B 站 / YouTube 链接开始学习',
      'overview.coverAlt': '封面',
      'overview.up': 'UP：{name}',
      'overview.unknown': '未知',
      'overview.duration': '时长 {time}',
      'overview.pages': 'P{page} / 共 {pages} P',
      'overview.transcript': '转写：{source}（{chars} 字）',
      'overview.notTranscribed': '未转写',
      'overview.chipSummary': '✓ AI 总结',
      'overview.chipNotes': '✓ 知识点',
      'overview.chipCards': '✓ {n} 张闪卡',
      'overview.openSource': '打开原片',
      'overview.exportMarkdown': '导出 Markdown',
      'overview.exportSrt': '导出 SRT 字幕',
      'overview.favorited': '★ 已收藏',
      'overview.favorite': '☆ 收藏',
      'overview.redoSummary': '重做总结',
      'overview.tagsLabel': '标签：',
      'overview.tagsPlaceholder': '逗号分隔，回车保存…',
      'overview.tagsAria': '编辑标签',
      'overview.saveTags': '保存标签',
      'overview.startLearning': '开始学习',
      'overview.learnPipeline': '一条龙生成：AI 总结 → 知识点笔记 → 思维导图 → 闪卡 → 自测题。也可以单独生成。',
      'overview.filesDir': '文件目录：{path}',
      'overview.noMedia': '（未保存媒体）',
      'overview.aiSummaryBtn': 'AI 总结',
      'overview.notesBtn': '知识点',
      'overview.cardsBtn': '闪卡',
      'overview.quizBtn': '自测题',
      'view.noSelection': '还没有选择视频',
      'noContent.summary': '还没有 AI 总结。',
      'action.generateSummary': '生成 AI 总结',
      'noContent.notes': '还没有知识点笔记。',
      'action.extractNotes': '提取知识点',
      'notes.keyConcepts': '关键概念',
      'notes.keyFormulas': '关键数字 / 公式 / 参数',
      'notes.tips': '易错点与提醒',
      'notes.takeaways': '核心收获',
      'notes.parenthetical': '（{note}）',
      'punct.colon': '：',
      'mindmap.needsNotes': '思维导图由知识点笔记自动生成。先提取知识点。',
      'mindmap.timestampHint': '点击时间戳可跳回原片对应位置',
      'mindmap.rootFallback': '视频知识结构',
      'noContent.cards': '还没有复习闪卡。',
      'action.generateCards': '生成闪卡',
      'cards.countHint': '共 {n} 张 · 点击卡片翻面，先自己回忆答案再对照',
      'cards.showAnswer': '点击显示答案',
      'cards.review': '[{time}] 回看',
      'noContent.quiz': '还没有自测题。',
      'action.generateQuiz': '生成自测题',
      'quiz.countHint': '共 {n} 题 · 点击题目下方按钮查看答案和解析',
      'quiz.hideAnswer': '收起答案',
      'quiz.showAnswer': '看答案',
      'quiz.answer': '答案：',
      'quiz.explain': '解析：',
      'transcript.empty': '还没有转写稿。先运行「仅转写」。',
      'transcript.sourceHint': '来源：{source} · {n} 段 · 点击时间戳跳回原片',
      'ask.intro': '基于视频转写稿回答，会先检索最相关的片段，引用时间戳可点击回看。',
      'ask.citations': '依据片段（{n}）',
      'ask.examples': '试着问：视频的核心观点是什么？ / 作者提到的步骤有哪些？ / 某个概念是什么意思？',
      'ask.placeholder': '针对这个视频提问...',
      'ask.thinking': '思考中...',
      'ask.submit': '提问',
      'progress.defaultPhase': '处理中...',
      'progress.ariaLabel': '任务进度',
      'progress.running': '进行中',
      'progress.doneCount': '已完成 {current} / {total}',
      'progress.working': '正在处理，请稍候…',
      'progress.notFinished': '任务未完成',
      'progress.noTask': '当前没有运行中的任务',
      'progress.cancel': '取消任务',
      'progress.whisperHint': '首次转写需要下载 Whisper 模型，可能较慢；可以在下方看到实时日志。',
      'progress.waitingLogs': '等待日志...',
      'progress.logAria': '任务日志',
      'progress.backOverview': '← 回到概览',
      'progress.phase.fetchInfo': '获取视频信息',
      'progress.phase.fetchSubtitle': '获取字幕',
      'progress.phase.download': '下载媒体',
      'progress.phase.transcribe': '语音转写',
      'progress.phase.summary': '生成 AI 总结',
      'progress.phase.notes': '提取知识点',
      'progress.phase.cards': '生成闪卡',
      'progress.phase.quiz': '生成自测题',
      'progress.phase.ask': '检索与回答',
      'progress.phase.export': '导出',
      'progress.phase.chunkSummary': '分块总结 {current} / {total}',
      'progress.phase.chunkNotes': '分块提取知识点 {current} / {total}',
      'progress.phase.chunkCards': '分块生成闪卡 {current} / {total}',
      'progress.phase.chunkQuiz': '分块生成自测题 {current} / {total}',
      'partial.failed': '部分内容没有生成成功：{labels}。 ',
      'partial.retry': '重试失败项',
      'error.search': '搜索失败：{message}',
      'error.saveTags': '保存标签失败：{message}',
      'error.favorite': '收藏失败：{message}',
      'pack.generated': '已生成只读知识包：{dir}（{count} 个视频，已去掉媒体与 Cookie）',
      'error.pack': '生成失败：{message}',
      'error.readVideo': '读取视频失败：{message}',
      'job.panelClosed': '面板已关闭',
      'job.cancelled': '任务已取消',
      'job.failed': '任务失败',
      'job.timeout': '任务等待超时（超过 2 小时）',
      'job.submitted': '提交任务...',
      'error.emptyUrl': '先粘贴一个 B 站或 YouTube 视频链接',
      'job.ingestBusy': '转写中，请稍候...',
      'job.learnBusy': '学习中：转写 → 总结 → 笔记 → 闪卡 → 测验...',
      'fail.summary': 'AI 总结',
      'fail.notes': '知识点',
      'fail.cards': '闪卡',
      'fail.quiz': '自测题',
      'job.label.summary': '生成 AI 总结...',
      'job.label.notes': '提取知识点...',
      'job.label.cards': '生成闪卡...',
      'job.label.quiz': '生成自测题...',
      'job.label.export': '导出 Markdown...',
      'job.label.exportSrt': '正在导出 SRT 字幕...',
      'pack.exported': '已导出：{path}',
      'confirm.delete.title': '删除视频',
      'confirm.delete.body': '从本地资料库删除《{title}》？这会删除已下载的音视频和笔记。',
      'job.label.delete': '删除...',
      'error.ask': '追问失败：{message}',
      'qr.generating': '正在生成二维码...',
      'error.qrGenerate': '生成二维码失败：{message}',
      'qr.noCode': '没有拿到二维码',
      'qr.scanHint': '请用 B 站 App 扫码，并在手机上确认登录。二维码约 3 分钟有效。',
      'error.qrPoll': '轮询失败：{message}',
      'error.unknown': '未知',
      'qr.scanned': '已扫码，请在手机上确认登录...',
      'qr.expired': '二维码已过期，请点击「刷新二维码」重新生成',
      'qr.loginSuccess': '✅ 登录成功，Cookie 已保存。',
      'qr.loginSuccessUid': '✅ 登录成功（UID {uid}），Cookie 已保存。',
      'qr.status': '状态：{state}',
      'error.qrPollError': '轮询出错：{message}',
      'yt.connTesting': '正在测试 YouTube 连通性...',
      'yt.testOk': '✅ YouTube 可访问（{ms} ms）：{title}',
      'yt.testFail': '❌ YouTube 不可用：{message}',
      'error.unknownError': '未知错误',
      'error.ytTest': '测试失败：{message}',
      'bili.sessdataValid': '✅ SESSDATA 有效，已登录',
      'bili.sessdataValidName': '✅ SESSDATA 有效，已登录：{name}',
      'bili.sessdataSaved': 'SESSDATA 已保存（暂未校验成功，可能网络问题）',
      'bili.noSessdata': '未填写 SESSDATA，无需保存',
      'error.save': '保存失败：{message}',
      'settings.youtubeSaved': 'YouTube 设置已保存',
      'settings.transcribeSaved': '转写设置已保存',
      'confirm.logout.title': '退出 B 站登录',
      'confirm.logout.body': '退出 B 站登录并从 DSH 凭据库删除保存的登录凭据？',
      'confirm.logout.confirm': '退出登录',
      'qr.loggedOut': '已退出 B 站登录',
      'error.logout': '退出失败：{message}',
      'cookies.tooShort': 'cookies 内容太短',
      'cookies.importedSaved': '✅ YouTube cookies 已保存（{size}）',
      'cookies.importedFile': '✅ YouTube cookies 已导入文件 {name}（{size}）',
      'error.import': '导入失败：{message}',
      'error.readFile': '读取文件失败：{message}',
      'confirm.clearYt.title': '清除 YouTube cookies',
      'confirm.clearYt.body': '清除 YouTube cookies？之后遇到机器人验证的视频将无法访问。',
      'confirm.clearYt.confirm': '清除 cookies',
      'cookies.cleared': '已从 DSH 凭据库清除 YouTube cookies',
      'cookies.notFound': '未找到已保存的 YouTube cookies',
      'error.clear': '清除失败：{message}',
      'confirm.cleanStorage.title': '清理临时文件',
      'confirm.cleanStorage.body': '清理临时文件？只会删除 .yt-test / .yt-tmp-* / .qr-render.json 等临时产物，不会碰资料库、模型、设置或 cookies。',
      'confirm.cleanStorage.confirm': '清理临时文件',
      'storage.cleaned': '已清理 {count} 项，释放 {size}',
      'error.clean': '清理失败：{message}',
      'storage.opened': '已打开：{path}',
      'error.open': '打开失败：{message}',
      'storage.copied': '已复制路径',
      'error.copy': '复制失败：{message}',
      'settings.tab.bili': 'B 站',
      'settings.tab.youtube': 'YouTube',
      'settings.tab.transcribe': '转写与模型',
      'settings.tab.storage': '存储与依赖',
      'settings.sub.loggedIn': '已登录',
      'settings.sub.loggedOut': '未登录',
      'settings.sub.configured': '已配置',
      'settings.sub.notConfigured': '未配置',
      'settings.sub.transcribe': '共享 · {model}',
      'settings.tablistAria': '设置分类',
      'settings.title': '设置',
      'settings.subtitle': '所有配置和登录凭据只保存在本机；B 站与 YouTube 分开配置，转写与存储为跨平台共享项。',
      'account.bili.loggedIn': '已登录：{name}{level}',
      'account.bili.loggedOut': '未登录 B 站',
      'account.uid': 'UID {id}',
      'account.bili.subOn': '登录态保存在 DSH 凭据库中（仅本机使用），用于需要登录的字幕 / 清晰度，不进入导出。',
      'account.bili.subOff': '不登录也能学习公开视频；登录后可获取部分仅登录可见的字幕与更高画质。',
      'account.yt.titleOn': '已配置 YouTube cookies',
      'account.yt.titleOff': '未配置 YouTube cookies',
      'account.yt.subOn': 'cookies 保存在 DSH 凭据库中（{size}），仅本机使用，不会上传；yt-dlp 调用时写入临时文件并在结束后删除。',
      'account.yt.subOff': '多数公开视频不用登录也能学；若遇到「确认不是机器人」或私有/会员视频，可在下方选择「从浏览器读取」或导入 cookies.txt。',
      'account.refresh': '刷新',
      'bili.panelAria': 'B 站设置',
      'bili.refreshQr': '刷新二维码',
      'bili.qrLogin': '扫码登录 B 站',
      'bili.closeQr': '关闭二维码',
      'bili.logout': '退出登录',
      'bili.clearStaleLogin': '清除失效登录',
      'bili.qrDialogAria': 'B 站扫码登录',
      'bili.qrAlt': 'B站登录二维码',
      'bili.qrUrlFallback': '二维码图片生成失败。请复制此链接到 B 站 App 打开：',
      'bili.qrScanTitle': '用 B 站手机 App 扫码并确认登录',
      'bili.qrValidHint': '二维码约 3 分钟有效。',
      'bili.qrRemaining': '剩余 {m} 分 {s} 秒',
      'bili.qrPrivacyHint': '扫码登录只获取 SESSDATA 等登录 Cookie，保存在 DSH 凭据库（仅本机）。建议使用 B 站小号。按 Esc 关闭。',
      'bili.closeQrWindow': '关闭扫码登录窗口',
      'bili.sessdataSummary': '手动填写 SESSDATA（可选，扫码登录的降级方式）',
      'bili.sessdataLabel': '只粘贴 SESSDATA 一个值，不要粘贴整段 Cookie',
      'bili.sessdataPlaceholderSaved': '已保存（留空表示不修改）',
      'bili.sessdataPlaceholderEmpty': 'SESSDATA=... 或 SESSDATA 的值',
      'bili.sessdataHow': '获取方式：浏览器登录 B 站 → 开发者工具 → Application → Cookies → 复制 SESSDATA。只保存这一个值，不会上传。',
      'bili.saveSettings': '保存 B 站设置',
      'yt.panelAria': 'YouTube 设置',
      'yt.whyNoQr':
        '为什么「从浏览器读取」对 Chrome/Edge 不管用？新版 Chrome/Edge 的 YouTube Cookie 是 v20 App-Bound 加密，yt-dlp 的 --cookies-from-browser 不支持解密（不是浏览器没退出）。其他工具能读，是因为它们自带解密或直接复用登录会话。本插件改为「用 Chrome 登录 YouTube」：另开一个独立的临时 Chrome 窗口，登录后自动导入 cookies——不碰你平时用的浏览器配置。也可继续用 cookies.txt 导入。',
      'yt.method1': '方式 1：导入 cookies.txt 文件',
      'yt.chooseFile': '选择 cookies.txt 并导入',
      'yt.fileHint': '文件内容只保存到 DSH 凭据库（本机），不上传。',
      'yt.exportHow': '导出方式：浏览器安装「Get cookies.txt LOCALLY」等扩展 → 打开 youtube.com 并登录 → 导出当前站点 cookies.txt。建议使用 Google 小号。',
      'yt.method2': '方式 2：直接粘贴 cookies.txt 全文',
      'yt.savePasted': '保存粘贴的 cookies',
      'yt.clearCookies': '清除 YouTube cookies',
      'yt.proxyLabel': '代理地址（可选）',
      'yt.proxyPlaceholder': '留空自动探测（本机 127.0.0.1:7890 等）；也可填 http://127.0.0.1:7890',
      'yt.proxyCurrentManual': '当前生效：{proxy}（手动配置）',
      'yt.proxyCurrentAuto': '当前生效：{proxy}（自动探测）',
      'yt.proxyNone': '未探测到可用代理，可手动填写。',
      'yt.testing': '测试中...',
      'yt.testBtn': '测试 YouTube 连通性',
      'yt.qualityLabel': '下载画质（仅影响 mp4，不影响字幕与转写）',
      'yt.saveSettings': '保存 YouTube 设置',
      'yt.genericTitle': '其他站点（generic / yt-dlp）',
      'yt.genericHint': '非 YouTube、非 B 站的其他 yt-dlp 站点可单独配置代理与下载画质；代理留空时沿用 YouTube 代理或自动探测，画质默认 720（独立，不跟随 YouTube 画质）。',
      'yt.perSiteTitle': '逐站点覆盖（perSite）',
      'yt.perSiteHint': '为某个通用站点单独设置代理/画质；未设置时沿用「其他站点」的值。',
      'yt.perSiteHost': '站点 host',
      'yt.perSiteProxy': '该站点代理（可留空）',
      'yt.perSiteHeight': '该站点画质',
      'yt.perSiteAdd': '添加站点',
      'yt.perSiteProxyInherit': '沿用通用代理',
      'yt.genericProxyLabel': '其他站点代理地址（可选）',
      'yt.genericProxyPlaceholder': '留空沿用 YouTube 代理或自动探测；也可填 http://127.0.0.1:7890',
      'yt.genericProxyHint': '只对 generic 适配器站点生效；B 站与 YouTube 不使用此代理。',
      'yt.genericQualityLabel': '其他站点下载画质（仅影响 mp4）',
      'tr.panelAria': '转写与模型设置',
      'tr.scopeHint': '以下设置对 B 站和 YouTube 都生效。',
      'tr.modelLabel': '语音转写模型（sherpa-onnx Whisper，本机 CPU）',
      'tr.modelHint': '只在视频没有可用字幕时才会用到。tiny 最快但精度较低；base 精度一般；small 推荐；medium 更准；large-v3 最准但最慢、下载也最大。',
      'tr.langLabel': '字幕与转写语言偏好',
      'tr.lang.zh': '中文',
      'tr.lang.en': 'English',
      'tr.lang.auto': '自动',
      'tr.langHint': '优先匹配的字幕语言；无字幕时作为 Whisper 语言提示。YouTube 无中文字幕且设为中文时会自动检测语言，避免英文音频被强行转成中文。',
      'tr.mediaLabel': '保存视频和音频',
      'tr.keepBoth': '保留 mp4 + m4a',
      'tr.audioOnly': '只保留音频',
      'tr.mediaHint': '保留 mp4 会占用更多磁盘空间（每个视频约 10–100 MB）。',
      'tr.currentModel': '当前 AI 模型',
      'tr.modelProvider': 'DSH 默认模型：{provider} / {model}',
      'tr.modelNone': '未选择默认模型（在 DSH 设置里选择）',
      'tr.modelHint2': '总结、知识点、思维导图、闪卡、自测、追问都会使用这个模型；转写与下载不消耗模型 token。',
      'tr.save': '保存转写设置',
      'st.panelAria': '存储与依赖',
      'st.dataDir': '数据目录',
      'st.dataDirHint': '插件所有数据都在这个目录（可用环境变量 VIDGLEAN_HOME 覆盖）。',
      'st.openDataDir': '打开数据目录',
      'st.openLibraryDir': '打开资料库目录',
      'st.copyPath': '复制路径',
      'st.refreshStats': '刷新统计',
      'st.recheck': '重新检测依赖',
      'st.rechecked': '已重新检测依赖',
      'st.clean': '清理临时文件',
      'st.usageTitle': '占用空间 · 合计 {size}',
      'st.part.library': '资料库 library',
      'st.part.models': 'Whisper 模型 models',
      'st.part.venv': '旧版 Python 环境 venv（可删）',
      'st.part.exports': '导出 exports',
      'st.part.bin': '工具 bin',
      'st.partFiles': '{files} 个文件 · {size}',
      'st.librarySummary': '资料库中有 {count} 个视频；配置文件 {file}{state}。',
      'st.settingsExists': '（{size}）',
      'st.settingsMissing': '（尚未创建，使用默认值）',
      'st.loading': '正在读取存储信息...',
      'st.layoutTitle': '目录结构',
      'st.layout.root': '（当前数据根）settings.json — 非敏感设置；登录 Cookie 已移至 DSH 凭据库（~/.dsh/.credentials.yaml）',
      'st.layout.library': 'library/<视频ID>/ — meta.json / transcript.json / summary.json / notes.json / cards.json / quiz.json / notes.md / audio.m4a / video.mp4 / cover.webp',
      'st.layout.creds': 'DSH 凭据库 — dsh-vidglean/bilibili 与 dsh-vidglean/youtube-cookies 两条记录；yt-dlp 调用期间才写临时文件',
      'st.layout.models': 'models/ — sherpa-onnx Whisper ONNX 模型（约 360 MB）与 Silero VAD',
      'st.layout.bin': 'bin/ — 独立 yt-dlp 二进制（首次使用自动下载，约 23 MB）',
      'st.layout.venv': 'venv/ — 旧版 Python 环境（已不再使用，可删除）',
      'st.layout.exports': 'exports/ — 任务结果 JSON 快照',
      'st.layout.hint': '上方「数据目录」显示真实路径；如要迁移数据目录，退出 DSH 后移动整个目录并设置 VIDGLEAN_HOME。',
      'st.depsTitle': '本机依赖自检',
      'st.dep.ffmpeg': 'FFmpeg：{version}',
      'st.notInstalled': '未安装',
      'st.dep.asr': '本地转写（sherpa-onnx Whisper）：{status}',
      'st.dep.asrReady': '已就绪（{model}）',
      'st.dep.asrNoNative': '缺少 sherpa-onnx-node 原生模块',
      'st.dep.asrNoModel': '模型未下载（首次转写自动下载 ~360 MB）',
      'st.dep.ytdlp': 'yt-dlp：{version}',
      'st.dep.ytdlpMissing': '未下载（首次使用自动下载 ~23 MB）',
      'st.dep.qrcode': '二维码渲染：内置 uqr（纯 JS，零额外依赖）',
      'st.dep.ytProxy': 'YouTube 代理：{proxy}',
      'st.dep.proxyNone': '未探测到',
      'st.dep.biliLogin': 'B 站登录：{status}',
      'st.dep.biliCookieSet': '已配置 Cookie',
      'st.dep.biliNoLogin': '未登录（公开视频可学习）',
      'st.dep.ytCookies': 'YouTube cookies：{status}',
      'st.dep.ytCookiesSet': '已配置',
      'st.dep.ytCookiesUnset': '未配置',
      'st.dep.model': '当前模型：{model}',
      'st.dep.modelNone': '未选择默认模型',
      'st.dep.rootLine': '数据目录：{path} · 插件 v{version}',
      'st.checking': '检查中...',
      'st.aboutTitle': '关于本插件',
      'st.aboutLine': '观笺 · VidGlean v{version} · DSH 原生插件 · 多平台视频学习与知识库',
      'st.depsLine':
        '依赖：DSH 宿主 + FFmpeg；npm 运行期依赖仅 uqr · sherpa-onnx-node · https-proxy-agent · p-limit；yt-dlp 独立二进制与 Whisper ONNX 模型首次使用时自动下载。define-tool 来自官方 @deepseek-ai/dsh-tools peer 依赖（MIT）。',
      'st.docsLine': '文档：README.md（使用）、docs/ARCHITECTURE.md（架构）、docs/PROVENANCE.md（出处）、CHANGELOG.md（变更）。',
      'overview.reviewTitle': '复习状态',
      'overview.reviewState.new': '未学',
      'overview.reviewState.learning': '学习中',
      'overview.reviewState.reviewed': '已复习',
      'overview.reviewState.mastered': '已掌握',
      'overview.reviewCount': '已复习 {n} 次',
      'overview.reviewCountNone': '还没有复习记录',
      'overview.reviewLast': '上次复习：{date}',
      'overview.reviewHint': '点选状态只记一次复习；按 SM-2 评分（忘记/模糊/记住）会自动安排下次复习间隔与到期日。',
      'overview.reviewGradeAria': '按 SM-2 评分复习',
      'overview.gradeAgain': '忘了',
      'overview.gradeHard': '模糊',
      'overview.gradeGood': '记住了',
      'overview.reviewDue': '下次复习：{date}（间隔 {days} 天）',
      'overview.reviewAria': '设置复习状态',
      'overview.reviewSaved': '复习状态已更新：{state}（第 {n} 次复习）',
      'error.review': '保存复习状态失败：{message}',
      'overview.collectionsLabel': '合辑：',
      'overview.collectionsPlaceholder': '逗号分隔，如：深度学习, 论文精读；回车保存…',
      'overview.collectionsAria': '编辑合辑',
      'overview.saveCollections': '保存合辑',
      'overview.noCollections': '暂无合辑',
      'error.saveCollections': '保存合辑失败：{message}',
      'library.collectionFilterAria': '按合辑筛选',
      'library.collection.all': '全部合辑',
      'library.collection.label': '合辑：{name}',
      'library.reviewFilterAria': '按复习状态筛选',
      'library.review.any': '全部复习状态',
      'st.importPackTitle': '导入知识包',
      'st.importPackHint': '粘贴知识包目录（含 manifest.json 与 videos/）。只导入总结、笔记、闪卡、自测等文本，不含逐字稿、媒体与 Cookie；已存在的视频默认跳过。',
      'st.importPackPlaceholder': '知识包目录，如 ~/.dsh/vidglean/exports/knowledge-pack-…',
      'st.importPackAria': '知识包目录',
      'st.importPackBtn': '导入知识包',
      'st.importPackBusy': '导入中…',
      'st.importPackOverwrite': '覆盖已存在的视频（保留本地标签、合辑、收藏、复习状态）',
      'st.importPackMerge': '合并（去重，保留本地冲突）',
      'st.importPackNeedDir': '请先填写知识包目录',
      'st.importPackDone': '知识包导入完成：导入 {imported} 个，跳过 {skipped} 个，失败 {errors} 个',
      'st.importPackErrors': '失败项：{detail}',
      'error.importPack': '导入知识包失败：{message}',
      'markdown.jumpTo': '跳到视频 {ts}',
      'error.code.jobConflict': '已有任务正在运行，请等待其完成或先取消当前任务。',
      'error.code.metaLockTimeout': '等待写入锁超时，请稍后重试。',
      'error.code.badSetting': '设置项不受支持，请刷新后重试。',
      'error.code.bodyTooLarge': '请求内容过大。',
      'error.code.jobInterrupted': '插件进程重启，任务中断；可重新提交。',
      'error.code.noLlm': '当前 profile 没有可用的模型服务。',
      'error.code.noModel': '还没有可用的默认模型，请先在 DSH 里选一个模型。',
      'jobs.interrupted': '上次任务因插件重启而中断，可重新提交。',
      'home.title': '学习首页',
      'home.eyebrow': '我的学习工作台',
      'home.stat.videos': '视频',
      'home.stat.cards': '闪卡',
      'home.stat.quiz': '自测题',
      'home.stat.chapters': '章节',
      'home.stat.concepts': '概念',
      'home.stat.reviews': '复习次数',
      'home.queueTitle': '今日复习',
      'home.queueHint': 'SM-2 间隔重复：按到期日优先排序（已到期 → 即将到期），无到期日的旧记录回退到状态排序。',
      'home.stat.dueToday': '今日到期',
      'home.queueEmpty': '还没有可复习的闪卡或自测题。',
      'home.reviewActivity': '复习记录（近 14 天）',
      'home.reviewToday': '今日 {n} 次',
      'home.review7d': '近 7 天 {n} 次',
      'home.reason.new': '新学',
      'home.reason.due': '待复习',
      'home.reason.stale': '该回顾了',
      'home.cardsN': '{n} 张卡',
      'home.quizN': '{n} 道题',
      'home.reviewNow': '去复习',
      'home.recentTitle': '最近学习',
      'home.conceptTitle': '概念索引',
      'home.conceptHint': '跨视频汇总的知识点；点来源可回到对应笔记。',
      'home.crossVideos': '跨 {n} 个视频',
      'home.fromVideo': '来源：{title}',
      'home.showAll': '展开全部（{n}）',
      'home.showLess': '收起',
      'home.open': '学习首页',
      'home.emptyHint': '在上方粘贴 B 站或 YouTube 链接，点「学习」开始。',
      'player.label': '视频播放器',
      'player.audioLabel': '音频播放器',
      'player.hint': '点击正文里的时间戳可直接跳到对应进度。',
      'yt.freeHint': '多数公开视频不用登录也能学：粘贴链接直接点「学习」即可。只有遇到「确认不是机器人」、私有或会员视频时，才需要读取浏览器里的 YouTube 登录态。',
      'yt.browserLabel': '从浏览器读取 YouTube 登录态',
      'yt.browserNone': '不使用（仅公开视频）',
      'yt.chromeLogin': '用 Chrome 登录 YouTube',
      'yt.chromeLoginHint': '会打开一个独立的 Chrome 窗口（用临时配置，不动你平时用的浏览器与登录）。在里面登录 Google/YouTube 后自动保存登录态并关闭窗口。',
      'yt.chromeLoginWaiting': '请在弹出的 Chrome 窗口里登录 YouTube…登录完成后会自动保存。',
      'yt.chromeLoginOpening': '正在打开 Chrome 登录窗口…',
      'yt.chromeLoginSaving': '检测到已登录，正在保存 cookies…',
      'yt.chromeLoginDone': '✅ 已从 Chrome 登录窗口导入 YouTube 登录态（{n} 条 cookies）',
      'yt.chromeLoginCancel': '取消登录窗口',
      'yt.chromeLoginCanceled': '已关闭 Chrome 登录窗口。',
      'yt.chromeLoginClosed': 'Chrome 登录窗口已关闭。',
      'yt.chromeLoginExpired': '登录窗口已超时关闭，请重新点一次。',
      'yt.chromeLoginNoBrowser': '没找到 Chrome 或 Edge：请先安装 Chrome，或用下面的 cookies.txt 导入。',
      'yt.chromeLoginFail': 'Chrome 登录未完成：{message}',
      'yt.browserHint':
        '旧版 Chrome/Edge 或 Firefox 可让 yt-dlp 直接读取；新版 Chrome/Edge 的 v20 Cookie 读不了（点上面「用 Chrome 登录 YouTube」更稳）。有 cookies.txt 时以 cookies.txt 为准。',
      'yt.browserTestBtn': '读取该浏览器并测试',
      'yt.testOkBrowser': '已从 {browser} 读取 cookies：YouTube 可访问（{ms} ms）：{title}',
      'error.code.cookieDbLocked': '读取浏览器 Cookie 数据库失败：浏览器正在运行占用了数据库。请完全退出该浏览器（含后台托盘）后重试，或换 Firefox，或导入 cookies.txt。',
      'error.code.cookieDecrypt':
        '读取浏览器 Cookie 失败：新版 Chrome/Edge 的 Cookie 是 v20 App-Bound 加密，yt-dlp 无法解密（不是没关浏览器）。请用「用 Chrome 登录 YouTube」独立窗口登录，或导入 cookies.txt。',
      'error.code.cookieDbMissing': '找不到该浏览器的 Cookie 数据库：可能未安装这个浏览器，或还没打开过它。请换一个已登录过 YouTube 的浏览器，或导入 cookies.txt。',
      'error.code.youtubeBot': 'YouTube 要求确认不是机器人：请到「设置 → YouTube」选择浏览器读取 cookies，或导入 cookies.txt，或更换代理节点。',
      'error.code.youtubePrivate': '这是私有视频，需要登录后才有权限：请从浏览器读取 cookies 或导入 cookies.txt。',
      'error.code.youtubeMembers': '会员专属视频，需要加入频道会员的账号 cookies。',
      'kb.back': '← 返回视频学习',
      'kb.eyebrow': '语义知识库',
      'kb.title': '知识库',
      'kb.subtitle': '对全部视频的转写、笔记与题目做语义检索：embedding 找意思相近的片段，再与 BM25 关键词混合排序。',
      'kb.open': '知识库 →',
      'kb.tablistAria': '知识库页面',
      'kb.tab.search': '检索',
      'kb.tab.ask': '全库问答',
      'kb.tab.data': '索引与数据',
      'kb.refresh': '刷新',
      'kb.loadFail': '读取知识库状态失败：{message}',
      'kb.reindex': '重建向量索引',
      'kb.reindexing': '正在建立向量索引…',
      'kb.reindexFail': '重建索引失败：{message}',
      'kb.reindexDone': '索引完成：{chunks} 个片段，新嵌入 {embedded}，复用 {reused}，维度 {dim}。',
      'kb.status.ready': '语义检索就绪',
      'kb.status.partial': '索引需要更新',
      'kb.status.offline': 'Embedding 服务未连接',
      'kb.status.disabled': '语义检索已关闭',
      'kb.status.noindex': '还没有向量索引',
      'kb.status.modelMissing': '未安装模型 {model}',
      'kb.stat.videos': '视频',
      'kb.stat.chunks': '可检索片段',
      'kb.stat.embedded': '已向量化',
      'kb.stat.dim': '向量维度',
      'kb.stat.bytes': '索引大小',
      'kb.search.placeholder': '用自然语言描述你想找的内容，例如「怎么调整学习率」',
      'kb.search.aria': '语义搜索知识库',
      'kb.search.button': '检索',
      'kb.search.busy': '检索中…',
      'kb.search.modeAria': '检索方式',
      'kb.search.mode.auto': '混合',
      'kb.search.mode.semantic': '语义',
      'kb.search.mode.keyword': '关键词',
      'kb.search.hint.auto': '余弦相似度 + BM25 关键词融合排序',
      'kb.search.hint.semantic': '只用 embedding 的语义相似度',
      'kb.search.hint.keyword': '只用 BM25 关键词，不调用 embedding',
      'kb.search.summary': '「{q}」的 {n} 条结果 · {mode} · {ms} ms',
      'kb.search.degraded': '语义检索不可用，已回退关键词检索：{reason}',
      'kb.search.none': '没有找到相关片段。',
      'kb.search.noneHint': '换个说法，或切换到「关键词」模式再试。',
      'kb.search.emptyTitle': '输入一个问题，开始检索整个知识库',
      'kb.search.emptySub': '可以搜转写原文、知识点、概念、闪卡、自测题和 AI 总结；每条结果都能跳回视频对应的时间点。',
      'kb.search.samples': '试试',
      'kb.search.sample1': '核心概念是什么？',
      'kb.search.sample2': '有哪些易错点？',
      'kb.search.sample3': '视频讲了什么？',
      'kb.search.fail': '检索失败：{message}',
      'kb.result.jump': '在视频中查看',
      'kb.result.semantic': '语义 {n}',
      'kb.result.lexical': '关键词 {n}',
      'kb.result.openTitle': '打开视频并跳到这个时间点',
      'kb.result.kind.transcript': '字幕',
      'kb.result.kind.notes': '笔记',
      'kb.result.kind.concept': '概念',
      'kb.result.kind.card': '闪卡',
      'kb.result.kind.quiz': '自测',
      'kb.result.kind.summary': '总结',
      'kb.result.kind.meta': '简介',
      'kb.ask.desc': '先用语义检索找出证据片段，再让模型按编号与时间戳引用作答。',
      'kb.ask.placeholder': '基于全库提问，例如「这几期视频都提到了哪些学习方法？」',
      'kb.ask.aria': '向全库提问',
      'kb.ask.button': '提问全库',
      'kb.ask.busy': '检索并作答中…',
      'kb.ask.empty': '回答会显示在这里，并标注来源视频与时间点。',
      'kb.ask.cites': '引用（{n}）',
      'kb.ask.sources': '依据片段（{n}）',
      'kb.ask.fail': '问答失败：{message}',
      'kb.ask.retrieval': '检索方式：{mode}',
      'kb.data.storageTitle': '数据存在哪里',
      'kb.data.storageDesc': '原始学习资料都在 library/，是唯一事实来源；向量索引只是可重建的缓存，删掉不会丢学习内容。',
      'kb.data.pathRoot': '数据根目录',
      'kb.data.pathLibrary': '学习资料（事实来源）',
      'kb.data.pathEmbed': '向量索引（缓存，可删）',
      'kb.data.pathSearch': '关键词索引（缓存）',
      'kb.data.pipelineTitle': '检索是怎么工作的',
      'kb.data.pipeline1': '把每个视频的转写、笔记、概念、闪卡、自测与总结切成约 420 字的片段（chunk）。',
      'kb.data.pipeline2': '用 Ollama embedding 模型把片段压成向量，写在 cache/embeddings/<视频ID>.json（base64 Float32），不塞进 meta.json。',
      'kb.data.pipeline3': '检索时把问题也向量化，按余弦相似度排序；「混合」模式叠加 BM25 关键词分（最多 +0.08），只被关键词命中的片段也会补进来。',
      'kb.data.pipeline4': '内容 hash 没变的片段不会重复嵌入；换模型或点「重建向量索引」才会重算。Ollama 不可用时自动回退关键词检索。',
      'kb.data.videoTitle': '已索引的视频',
      'kb.data.colVideo': '视频',
      'kb.data.colChunks': '片段',
      'kb.data.colEmbedded': '已嵌入',
      'kb.data.colDim': '维度',
      'kb.data.colModel': '模型',
      'kb.data.colUpdated': '更新',
      'kb.data.needReindex': '待重建',
      'kb.data.noVideos': '资料库还是空的：先到「视频学习」录入一个视频。',
      'kb.data.settingsTitle': 'Embedding 设置',
      'kb.data.provider': '提供方',
      'kb.data.providerOllama': 'Ollama（本地）',
      'kb.data.providerOff': '关闭（仅关键词检索）',
      'kb.data.baseUrl': 'Ollama 地址',
      'kb.data.model': 'Embedding 模型',
      'kb.data.save': '保存设置',
      'kb.data.saved': '已保存，正在刷新索引状态…',
      'kb.data.saveFail': '保存失败：{message}',
      'kb.data.modelHint': '先在 Ollama 里拉取模型（如 ollama pull qwen3-embedding:0.6b）；换模型后需要重建索引。',
      'kb.data.probe': 'Ollama 探测：{ms} ms',
      'kb.data.indexEmpty': '尚未建立向量索引 — 点右上角「重建向量索引」即可，本机已装 Ollama 与模型时约需数秒。',
      'kb.cover.label': '向量覆盖率',
      'kb.status.reindexNeeded': '待重建 {n} 个视频',
      'kb.ask.ai': 'AI 回答',
      'kb.ask.sampleTitle': '试试这些问题',
      'kb.ask.sample1': '这几期视频都提到了哪些学习方法？',
      'kb.ask.sample2': 'TextFold 的折叠层级是什么？',
      'kb.ask.sample3': '怎么调整学习率？',
      'kb.data.pathHint': '原始资料只读；cache/embeddings 是可删除、可重建的派生缓存。',
      'kb.filter.aria': '限定检索范围',
      'kb.filter.platformAria': '按平台筛选知识库',
      'kb.filter.tagAria': '按标签筛选知识库',
      'kb.filter.allTags': '全部标签',
      'kb.filter.clear': '清除筛选',
      'progress.phase.reindex': '构建检索索引',
      'jobs.historyTitle': '任务历史',
      'jobs.empty': '还没有任务记录',
      'jobs.loading': '读取任务记录…',
      'jobs.refresh': '刷新',
      'jobs.clear': '清除已结束',
      'jobs.clearConfirmTitle': '清除已结束的任务？',
      'jobs.clearConfirmDesc': '将删除 {n} 条已结束的任务记录；正在运行的任务不受影响。',
      'jobs.clearConfirm': '清除',
      'jobs.cleared': '已清除 {n} 条任务记录',
      'jobs.startedAt': '开始于 {time}',
      'jobs.logs': '日志（{n} 条）',
      'jobs.status.running': '进行中',
      'jobs.status.done': '已完成',
      'jobs.status.error': '失败',
      'jobs.status.cancelled': '已取消',
      'jobs.status.interrupted': '已中断',
      'jobs.action.summary': 'AI 总结',
      'jobs.action.notes': '知识点',
      'jobs.action.cards': '闪卡',
      'jobs.action.quiz': '自测',
      'jobs.action.export': '导出',
      'jobs.action.delete': '删除',
      'jobs.action.ingest': '转写',
      'jobs.action.learn': '一键学习',
      'jobs.action.ask': '追问',
      'jobs.action.askAll': '全库问答',
      'jobs.action.reindex': '重建索引',
    };

    /* ---------------- i18n en dictionary (same key set as ZH) ---------------- */
    const EN = {
      'app.title': 'VidGlean',
      'app.subtitle': 'Bilibili / YouTube · video & audio download · captions or local speech transcription · AI summary · notes · mind map · flashcards · quiz · timestamped Q&A',
      'app.filteredOut': 'The current video is not in the filtered results on the left. ',
      'app.backToAll': 'Back to all',
      'app.emptyLine1': 'Turn Bilibili or YouTube videos into study and review notes.',
      'app.emptyLine2': 'Paste a link → Learn → summary / notes / mind map / flashcards / quiz / Q&A.',
      'header.biliTitle': 'Open Bilibili login settings',
      'header.biliStatus': '● Bilibili: {status}',
      'header.notLoggedIn': 'Not signed in',
      'header.biliExpired': 'Login expired',
      'header.biliSignedIn': 'Signed in as {name}',
      'header.youtubeTitle': 'Open YouTube settings',
      'header.youtubeStatus': '● YouTube: {status}',
      'header.youtubeConfigured': 'cookies configured',
      'header.youtubeNotConfigured': 'works without login',
      'header.backToLibrary': '← Back to library',
      'header.settingsHint': 'Settings only affect new jobs; running jobs keep the configuration they started with.',
      'header.urlPlaceholder': 'Paste a Bilibili / YouTube link, or any yt-dlp-supported site URL (Vimeo, TED, etc.)...',
      'header.processing': 'Processing...',
      'header.learn': 'Learn',
      'header.urlAria': 'Video URL',
      'header.ingestOnlyTitle': 'Only download/transcribe; do not call the model',
      'header.ingestOnly': 'Transcribe only',
      'header.settingsAria': 'Open settings',
      'header.settings': '⚙ Settings',
      'header.exportPackTitle': 'Export a read-only knowledge pack (text + manifest, no media/cookies)',
      'header.packing': 'Packing…',
      'header.exportPack': 'Export knowledge pack',
      'header.busyBanner': '⏳ {busy}  Click here for live logs',
      'header.view': 'View',
      'common.close': 'Close',
      'common.cancel': 'Cancel',
      'common.delete': 'Delete',
      'list.separator': ', ',
      'library.title': 'My library ({n})',
      'library.platformFilterAria': 'Filter library by platform',
      'library.filter.all': 'All',
      'library.filter.bilibili': 'Bilibili',
      'library.filter.youtube': 'YouTube',
      'library.filter.generic': 'Other sites',
      'library.statusFilterAria': 'Filter by learning status',
      'library.status.any': 'Any status',
      'library.status.done': 'Complete',
      'library.status.pending': 'Pending',
      'library.status.untranscribed': 'Not transcribed',
      'library.status.failed': 'Failed',
      'library.searchPlaceholder': 'Search title / author / video ID...',
      'library.searchAria': 'Search library',
      'library.searchTitle': 'More than titles: search summaries, notes, concepts and transcript text',
      'library.searchBody': 'Search text',
      'library.showing': 'Showing {shown} / {total}',
      'library.clearFilters': 'Clear all filters',
      'library.kbSearchSummary': 'Full-library text search "{q}": {n} matches ',
      'library.clear': 'Clear',
      'library.emptyTitle': 'No learning records yet.',
      'library.invalidMeta': 'broken meta',
      'library.invalidMetaTitle': 'meta.json could not be parsed; showing a placeholder from the folder name. Fix or delete the folder, then refresh.',
      'library.emptyHint': 'Paste a Bilibili or YouTube link above and click "Learn".',
      'library.noMatches': 'No videos match the current filters.',
      'library.favoriteTitle': 'Favorited',
      'library.badge.summary': 'Summary',
      'library.badge.notes': 'Notes',
      'tabs.overview': 'Overview',
      'tabs.summary': 'AI Summary',
      'tabs.notes': 'Notes',
      'tabs.mindmap': 'Mind map',
      'tabs.cards': 'Flashcards',
      'tabs.quiz': 'Quiz',
      'tabs.transcript': 'Transcript',
      'tabs.ask': 'Q&A',
      'tabs.progress': 'Progress',
      'tabs.studyAria': 'Study views',
      'dialog.defaultTitle': 'Confirm',
      'dialog.defaultConfirm': 'Confirm',
      'dialog.defaultCancel': 'Cancel',
      'platform.youtube': 'YouTube',
      'platform.bilibili': 'Bilibili',
      'platform.otherSite': 'Other site',
      'platform.other': 'Other',
      'overview.pick': 'Select a video on the left, or paste a Bilibili / YouTube link to start learning',
      'overview.coverAlt': 'Cover',
      'overview.up': 'Uploader: {name}',
      'overview.unknown': 'Unknown',
      'overview.duration': 'Duration {time}',
      'overview.pages': 'Part {page} / {pages}',
      'overview.transcript': 'Transcript: {source} ({chars} chars)',
      'overview.notTranscribed': 'Not transcribed',
      'overview.chipSummary': '✓ AI Summary',
      'overview.chipNotes': '✓ Notes',
      'overview.chipCards': '✓ {n} flashcards',
      'overview.openSource': 'Open source video',
      'overview.exportMarkdown': 'Export Markdown',
      'overview.exportSrt': 'Export SRT',
      'overview.favorited': '★ Favorited',
      'overview.favorite': '☆ Favorite',
      'overview.redoSummary': 'Regenerate summary',
      'overview.tagsLabel': 'Tags:',
      'overview.tagsPlaceholder': 'Comma separated; press Enter to save…',
      'overview.tagsAria': 'Edit tags',
      'overview.saveTags': 'Save tags',
      'overview.startLearning': 'Start learning',
      'overview.learnPipeline': 'One-click pipeline: AI summary → notes → mind map → flashcards → quiz. You can also generate each separately.',
      'overview.filesDir': 'File folder: {path}',
      'overview.noMedia': '(no media saved)',
      'overview.aiSummaryBtn': 'AI summary',
      'overview.notesBtn': 'Notes',
      'overview.cardsBtn': 'Flashcards',
      'overview.quizBtn': 'Quiz',
      'view.noSelection': 'No video selected',
      'noContent.summary': 'No AI summary yet.',
      'action.generateSummary': 'Generate AI summary',
      'noContent.notes': 'No notes yet.',
      'action.extractNotes': 'Extract notes',
      'notes.keyConcepts': 'Key concepts',
      'notes.keyFormulas': 'Key figures / formulas / parameters',
      'notes.tips': 'Common pitfalls and tips',
      'notes.takeaways': 'Key takeaways',
      'notes.parenthetical': ' ({note})',
      'punct.colon': ': ',
      'mindmap.needsNotes': 'The mind map is generated from your notes. Extract notes first.',
      'mindmap.timestampHint': 'Click a timestamp to jump to that point in the source video',
      'mindmap.rootFallback': 'Video knowledge structure',
      'noContent.cards': 'No flashcards yet.',
      'action.generateCards': 'Generate flashcards',
      'cards.countHint': '{n} cards · Click a card to flip; recall the answer before checking',
      'cards.showAnswer': 'Click to show answer',
      'cards.review': '[{time}] Review',
      'noContent.quiz': 'No quiz yet.',
      'action.generateQuiz': 'Generate quiz',
      'quiz.countHint': '{n} questions · Click a button below a question to see the answer and explanation',
      'quiz.hideAnswer': 'Hide answer',
      'quiz.showAnswer': 'Show answer',
      'quiz.answer': 'Answer: ',
      'quiz.explain': 'Explanation: ',
      'transcript.empty': 'No transcript yet. Run "Transcribe only" first.',
      'transcript.sourceHint': 'Source: {source} · {n} segments · Click a timestamp to jump to the source video',
      'ask.intro': 'Answers are based on the video transcript; the most relevant passages are retrieved first, and cited timestamps can be clicked to review.',
      'ask.citations': 'Cited passages ({n})',
      'ask.examples': "Try asking: What is the video's core argument? / What steps does the author mention? / What does a certain concept mean?",
      'ask.placeholder': 'Ask a question about this video...',
      'ask.thinking': 'Thinking...',
      'ask.submit': 'Ask',
      'progress.defaultPhase': 'Processing...',
      'progress.ariaLabel': 'Task progress',
      'progress.running': 'In progress',
      'progress.doneCount': '{current} / {total} done',
      'progress.working': 'Working, please wait…',
      'progress.notFinished': 'Task not finished',
      'progress.noTask': 'No running task',
      'progress.cancel': 'Cancel task',
      'progress.whisperHint': 'The first transcription downloads the Whisper model and may be slow; live logs appear below.',
      'progress.waitingLogs': 'Waiting for logs...',
      'progress.logAria': 'Task log',
      'progress.backOverview': '← Back to overview',
      'progress.phase.fetchInfo': 'Fetching video info',
      'progress.phase.fetchSubtitle': 'Fetching captions',
      'progress.phase.download': 'Downloading media',
      'progress.phase.transcribe': 'Transcribing audio',
      'progress.phase.summary': 'Generating AI summary',
      'progress.phase.notes': 'Extracting study notes',
      'progress.phase.cards': 'Generating flashcards',
      'progress.phase.quiz': 'Generating quiz',
      'progress.phase.ask': 'Searching transcript and answering',
      'progress.phase.export': 'Exporting',
      'progress.phase.chunkSummary': 'Summarizing chunk {current} / {total}',
      'progress.phase.chunkNotes': 'Extracting notes chunk {current} / {total}',
      'progress.phase.chunkCards': 'Generating flashcards chunk {current} / {total}',
      'progress.phase.chunkQuiz': 'Generating quiz chunk {current} / {total}',
      'partial.failed': 'Some items failed to generate: {labels}. ',
      'partial.retry': 'Retry failed items',
      'error.search': 'Search failed: {message}',
      'error.saveTags': 'Failed to save tags: {message}',
      'error.favorite': 'Failed to favorite: {message}',
      'pack.generated': 'Read-only knowledge pack created: {dir} ({count} videos; media and cookies removed)',
      'error.pack': 'Generation failed: {message}',
      'error.readVideo': 'Failed to load video: {message}',
      'job.panelClosed': 'Panel closed',
      'job.cancelled': 'Job cancelled',
      'job.failed': 'Job failed',
      'job.timeout': 'Job timed out (over 2 hours)',
      'job.submitted': 'Submitting job...',
      'error.emptyUrl': 'Paste a Bilibili or YouTube link first',
      'job.ingestBusy': 'Transcribing, please wait...',
      'job.learnBusy': 'Learning: transcribe → summarize → notes → flashcards → quiz...',
      'fail.summary': 'AI Summary',
      'fail.notes': 'Notes',
      'fail.cards': 'Flashcards',
      'fail.quiz': 'Quiz',
      'job.label.summary': 'Generating AI summary...',
      'job.label.notes': 'Extracting notes...',
      'job.label.cards': 'Generating flashcards...',
      'job.label.quiz': 'Generating quiz...',
      'job.label.export': 'Exporting Markdown...',
      'job.label.exportSrt': 'Exporting SRT captions...',
      'pack.exported': 'Exported: {path}',
      'confirm.delete.title': 'Delete video',
      'confirm.delete.body': 'Delete "{title}" from the local library? This removes downloaded media and notes.',
      'job.label.delete': 'Deleting...',
      'error.ask': 'Question failed: {message}',
      'qr.generating': 'Generating QR code...',
      'error.qrGenerate': 'Failed to generate QR code: {message}',
      'qr.noCode': 'No QR code received',
      'qr.scanHint': 'Scan with the Bilibili app and confirm login on your phone. The QR code is valid for about 3 minutes.',
      'error.qrPoll': 'Polling failed: {message}',
      'error.unknown': 'Unknown',
      'qr.scanned': 'Scanned; confirm login on your phone...',
      'qr.expired': 'QR code expired; click "Refresh QR code" to regenerate',
      'qr.loginSuccess': '✅ Signed in; cookie saved.',
      'qr.loginSuccessUid': '✅ Signed in (UID {uid}); cookie saved.',
      'qr.status': 'Status: {state}',
      'error.qrPollError': 'Polling error: {message}',
      'yt.connTesting': 'Testing YouTube connectivity...',
      'yt.testOk': '✅ YouTube reachable ({ms} ms): {title}',
      'yt.testFail': '❌ YouTube unavailable: {message}',
      'error.unknownError': 'Unknown error',
      'error.ytTest': 'Test failed: {message}',
      'bili.sessdataValid': '✅ SESSDATA valid; signed in',
      'bili.sessdataValidName': '✅ SESSDATA valid; signed in as {name}',
      'bili.sessdataSaved': 'SESSDATA saved (verification did not succeed yet; possibly a network issue)',
      'bili.noSessdata': 'No SESSDATA entered; nothing to save',
      'error.save': 'Save failed: {message}',
      'settings.youtubeSaved': 'YouTube settings saved',
      'settings.transcribeSaved': 'Transcription settings saved',
      'confirm.logout.title': 'Sign out of Bilibili',
      'confirm.logout.body': 'Sign out of Bilibili and delete the saved credentials from the DSH credential store?',
      'confirm.logout.confirm': 'Sign out',
      'qr.loggedOut': 'Signed out of Bilibili',
      'error.logout': 'Sign-out failed: {message}',
      'cookies.tooShort': 'Cookies content is too short',
      'cookies.importedSaved': '✅ YouTube cookies saved ({size})',
      'cookies.importedFile': '✅ YouTube cookies imported from {name} ({size})',
      'error.import': 'Import failed: {message}',
      'error.readFile': 'Failed to read file: {message}',
      'confirm.clearYt.title': 'Clear YouTube cookies',
      'confirm.clearYt.body': 'Clear YouTube cookies? Videos that require bot verification will become inaccessible afterwards.',
      'confirm.clearYt.confirm': 'Clear cookies',
      'cookies.cleared': 'Removed YouTube cookies from the DSH credential store',
      'cookies.notFound': 'No saved YouTube cookies found',
      'error.clear': 'Clear failed: {message}',
      'confirm.cleanStorage.title': 'Clean temporary files',
      'confirm.cleanStorage.body':
        'Clean temporary files? Only temporary artifacts such as .yt-test / .yt-tmp-* / .qr-render.json are removed; the library, models, settings and cookies are untouched.',
      'confirm.cleanStorage.confirm': 'Clean temporary files',
      'storage.cleaned': 'Cleaned {count} items, freed {size}',
      'error.clean': 'Clean failed: {message}',
      'storage.opened': 'Opened: {path}',
      'error.open': 'Open failed: {message}',
      'storage.copied': 'Path copied',
      'error.copy': 'Copy failed: {message}',
      'settings.tab.bili': 'Bilibili',
      'settings.tab.youtube': 'YouTube',
      'settings.tab.transcribe': 'Transcription & models',
      'settings.tab.storage': 'Storage & dependencies',
      'settings.sub.loggedIn': 'Signed in',
      'settings.sub.loggedOut': 'Not signed in',
      'settings.sub.configured': 'Configured',
      'settings.sub.notConfigured': 'Not configured',
      'settings.sub.transcribe': 'Shared · {model}',
      'settings.tablistAria': 'Settings categories',
      'settings.title': 'Settings',
      'settings.subtitle':
        'All settings and login credentials are stored on this machine only; Bilibili and YouTube are configured separately, while transcription and storage are shared across platforms.',
      'account.bili.loggedIn': 'Signed in: {name}{level}',
      'account.bili.loggedOut': 'Not signed in to Bilibili',
      'account.uid': 'UID {id}',
      'account.bili.subOn': 'Login state is kept in the DSH credential store (local only), used for login-gated captions / quality, and is never exported.',
      'account.bili.subOff': 'Public videos can be learned without signing in; signing in unlocks some members-only captions and higher quality.',
      'account.yt.titleOn': 'YouTube cookies configured',
      'account.yt.titleOff': 'YouTube cookies not configured',
      'account.yt.subOn':
        'Cookies are kept in the DSH credential store ({size}), used locally only and never uploaded; they are written to a temp file for yt-dlp and deleted afterwards.',
      'account.yt.subOff':
        'Most public videos work without signing in; for bot checks or private/members-only videos, pick a browser under Read YouTube sign-in from a browser or import cookies.txt.',
      'account.refresh': 'Refresh',
      'bili.panelAria': 'Bilibili settings',
      'bili.refreshQr': 'Refresh QR code',
      'bili.qrLogin': 'Sign in to Bilibili with QR',
      'bili.closeQr': 'Close QR code',
      'bili.logout': 'Sign out',
      'bili.clearStaleLogin': 'Clear stale login',
      'bili.qrDialogAria': 'Bilibili QR sign-in',
      'bili.qrAlt': 'Bilibili login QR code',
      'bili.qrUrlFallback': 'Could not generate the QR image. Copy this link and open it in the Bilibili app:',
      'bili.qrScanTitle': 'Scan with the Bilibili mobile app and confirm sign-in',
      'bili.qrValidHint': 'The QR code is valid for about 3 minutes.',
      'bili.qrRemaining': '{m} min {s} sec remaining',
      'bili.qrPrivacyHint':
        'QR sign-in only retrieves login cookies such as SESSDATA, stored in the DSH credential store (local only). A secondary Bilibili account is recommended. Press Esc to close.',
      'bili.closeQrWindow': 'Close QR sign-in window',
      'bili.sessdataSummary': 'Enter SESSDATA manually (optional fallback to QR sign-in)',
      'bili.sessdataLabel': 'Paste only the SESSDATA value, not the whole Cookie',
      'bili.sessdataPlaceholderSaved': 'Saved (leave blank to keep)',
      'bili.sessdataPlaceholderEmpty': 'SESSDATA=... or the SESSDATA value',
      'bili.sessdataHow':
        'How to get it: sign in to Bilibili in a browser → developer tools → Application → Cookies → copy SESSDATA. Only this value is stored and it is never uploaded.',
      'bili.saveSettings': 'Save Bilibili settings',
      'yt.panelAria': 'YouTube settings',
      'yt.whyNoQr':
        "Why doesn't 'Read from browser' work for Chrome/Edge? New Chrome/Edge store YouTube cookies with v20 App-Bound encryption, which yt-dlp's --cookies-from-browser cannot decrypt (quitting the browser does not help). Other tools can read them because they bundle a decryptor or reuse a live session. Here, use 'Sign in to YouTube with Chrome': it opens a separate temporary Chrome window, imports the cookies after you sign in, and never touches your normal profile. cookies.txt import still works too.",
      'yt.method1': 'Option 1: import a cookies.txt file',
      'yt.chooseFile': 'Choose cookies.txt and import',
      'yt.fileHint': 'File contents are stored only in the DSH credential store on this machine; nothing is uploaded.',
      'yt.exportHow':
        'To export: install a browser extension such as "Get cookies.txt LOCALLY" → open youtube.com and sign in → export cookies.txt for the current site. A secondary Google account is recommended.',
      'yt.method2': 'Option 2: paste the full cookies.txt',
      'yt.savePasted': 'Save pasted cookies',
      'yt.clearCookies': 'Clear YouTube cookies',
      'yt.proxyLabel': 'Proxy address (optional)',
      'yt.proxyPlaceholder': 'Leave blank to auto-detect (local 127.0.0.1:7890, etc.); or enter http://127.0.0.1:7890',
      'yt.proxyCurrentManual': 'Active: {proxy} (manual)',
      'yt.proxyCurrentAuto': 'Active: {proxy} (auto-detected)',
      'yt.proxyNone': 'No working proxy detected; you can enter one manually.',
      'yt.testing': 'Testing...',
      'yt.testBtn': 'Test YouTube connectivity',
      'yt.qualityLabel': 'Download quality (affects mp4 only, not captions or transcription)',
      'yt.saveSettings': 'Save YouTube settings',
      'yt.genericTitle': 'Other sites (generic / yt-dlp)',
      'yt.genericHint':
        'Other yt-dlp sites (not YouTube or Bilibili) can have their own proxy and download quality. An empty proxy falls back to the YouTube proxy or auto-detection; quality defaults to 720 (independent of YouTube).',
      'yt.perSiteTitle': 'Per-site overrides (perSite)',
      'yt.perSiteHint': 'Set a proxy / max height for one generic site; unset fields fall back to the generic values.',
      'yt.perSiteHost': 'Site host',
      'yt.perSiteProxy': 'Proxy for this site (optional)',
      'yt.perSiteHeight': 'Max height for this site',
      'yt.perSiteAdd': 'Add site',
      'yt.perSiteProxyInherit': 'use generic proxy',
      'yt.genericProxyLabel': 'Proxy for other sites (optional)',
      'yt.genericProxyPlaceholder': 'Blank reuses the YouTube proxy or auto-detection; e.g. http://127.0.0.1:7890',
      'yt.genericProxyHint': 'Only used for generic adapter sites; Bilibili and YouTube ignore this proxy.',
      'yt.genericQualityLabel': 'Download quality for other sites (mp4 only)',
      'tr.panelAria': 'Transcription and model settings',
      'tr.scopeHint': 'These settings apply to both Bilibili and YouTube.',
      'tr.modelLabel': 'Speech-to-text model (sherpa-onnx Whisper, local CPU)',
      'tr.modelHint':
        'Only used when a video has no usable captions. tiny is fastest but least accurate; base is average; small is recommended; medium is more accurate; large-v3 is the most accurate but slowest and largest to download.',
      'tr.langLabel': 'Caption and transcription language preference',
      'tr.lang.zh': 'Chinese',
      'tr.lang.en': 'English',
      'tr.lang.auto': 'Auto',
      'tr.langHint':
        'Preferred caption language; used as a Whisper language hint when no captions exist. YouTube auto-detects the language when no Chinese captions exist and Chinese is selected, avoiding forcing English audio into Chinese.',
      'tr.mediaLabel': 'Keep video and audio',
      'tr.keepBoth': 'Keep mp4 + m4a',
      'tr.audioOnly': 'Audio only',
      'tr.mediaHint': 'Keeping mp4 uses more disk space (about 10–100 MB per video).',
      'tr.currentModel': 'Current AI model',
      'tr.modelProvider': 'DSH default model: {provider} / {model}',
      'tr.modelNone': 'No default model selected (choose one in DSH settings)',
      'tr.modelHint2': 'Summaries, notes, mind maps, flashcards, quiz and Q&A all use this model; transcription and downloads do not consume model tokens.',
      'tr.save': 'Save transcription settings',
      'st.panelAria': 'Storage and dependencies',
      'st.dataDir': 'Data directory',
      'st.dataDirHint': 'All plugin data lives in this directory (override with the VIDGLEAN_HOME environment variable).',
      'st.openDataDir': 'Open data directory',
      'st.openLibraryDir': 'Open library folder',
      'st.copyPath': 'Copy path',
      'st.refreshStats': 'Refresh stats',
      'st.recheck': 'Recheck dependencies',
      'st.rechecked': 'Dependencies rechecked',
      'st.clean': 'Clean temporary files',
      'st.usageTitle': 'Disk usage · {size} total',
      'st.part.library': 'Library',
      'st.part.models': 'Whisper models',
      'st.part.venv': 'Legacy Python venv (removable)',
      'st.part.exports': 'Exports',
      'st.part.bin': 'Tools bin',
      'st.partFiles': '{files} files · {size}',
      'st.librarySummary': 'The library contains {count} videos; config file {file}{state}.',
      'st.settingsExists': ' ({size})',
      'st.settingsMissing': ' (not created yet; defaults in use)',
      'st.loading': 'Loading storage info...',
      'st.layoutTitle': 'Directory layout',
      'st.layout.root': '(current data root) settings.json — non-sensitive settings; login cookies moved to the DSH credential store (~/.dsh/.credentials.yaml)',
      'st.layout.library': 'library/<video ID>/ — meta.json / transcript.json / summary.json / notes.json / cards.json / quiz.json / notes.md / audio.m4a / video.mp4 / cover.webp',
      'st.layout.creds': 'DSH credential store — two records, dsh-vidglean/bilibili and dsh-vidglean/youtube-cookies; temp files are written only during yt-dlp calls',
      'st.layout.models': 'models/ — sherpa-onnx Whisper ONNX model (~360 MB) and Silero VAD',
      'st.layout.bin': 'bin/ — standalone yt-dlp binary (auto-downloaded on first use, ~23 MB)',
      'st.layout.venv': 'venv/ — legacy Python environment (no longer used; safe to delete)',
      'st.layout.exports': 'exports/ — job result JSON snapshots',
      'st.layout.hint': '"Data directory" above shows the real path; to move the data directory, quit DSH, move the whole folder, and set VIDGLEAN_HOME.',
      'st.depsTitle': 'Local dependency check',
      'st.dep.ffmpeg': 'FFmpeg: {version}',
      'st.notInstalled': 'Not installed',
      'st.dep.asr': 'Local transcription (sherpa-onnx Whisper): {status}',
      'st.dep.asrReady': 'Ready ({model})',
      'st.dep.asrNoNative': 'Missing sherpa-onnx-node native module',
      'st.dep.asrNoModel': 'Model not downloaded (auto-downloads ~360 MB on first transcription)',
      'st.dep.ytdlp': 'yt-dlp: {version}',
      'st.dep.ytdlpMissing': 'Not downloaded (auto-downloads ~23 MB on first use)',
      'st.dep.qrcode': 'QR rendering: built-in uqr (pure JS, zero extra dependencies)',
      'st.dep.ytProxy': 'YouTube proxy: {proxy}',
      'st.dep.proxyNone': 'Not detected',
      'st.dep.biliLogin': 'Bilibili login: {status}',
      'st.dep.biliCookieSet': 'Cookie configured',
      'st.dep.biliNoLogin': 'Not signed in (public videos can be learned)',
      'st.dep.ytCookies': 'YouTube cookies: {status}',
      'st.dep.ytCookiesSet': 'Configured',
      'st.dep.ytCookiesUnset': 'Not configured',
      'st.dep.model': 'Current model: {model}',
      'st.dep.modelNone': 'No default model selected',
      'st.dep.rootLine': 'Data directory: {path} · plugin v{version}',
      'st.checking': 'Checking...',
      'st.aboutTitle': 'About this plugin',
      'st.aboutLine': 'Guanjian · VidGlean v{version} · native DSH plugin · multi-platform video learning and knowledge base',
      'st.depsLine':
        'Dependencies: DSH host + FFmpeg; runtime npm dependencies are only uqr · sherpa-onnx-node · https-proxy-agent · p-limit; the standalone yt-dlp binary and Whisper ONNX model auto-download on first use. define-tool comes from the official @deepseek-ai/dsh-tools peer dependency (MIT).',
      'st.docsLine': 'Docs: README.md (usage), docs/ARCHITECTURE.md (architecture), docs/PROVENANCE.md (provenance), CHANGELOG.md (changelog).',
      'overview.reviewTitle': 'Review status',
      'overview.reviewState.new': 'Not started',
      'overview.reviewState.learning': 'Learning',
      'overview.reviewState.reviewed': 'Reviewed',
      'overview.reviewState.mastered': 'Mastered',
      'overview.reviewCount': 'Reviewed {n} times',
      'overview.reviewCountNone': 'No review log yet',
      'overview.reviewLast': 'Last reviewed: {date}',
      'overview.reviewHint': 'Picking a state only logs one review; SM-2 grading (Again / Hard / Good) schedules the next interval and due date.',
      'overview.reviewGradeAria': 'Grade the review (SM-2)',
      'overview.gradeAgain': 'Forgot',
      'overview.gradeHard': 'Fuzzy',
      'overview.gradeGood': 'Remembered',
      'overview.reviewDue': 'Next review: {date} (in {days} days)',
      'overview.reviewAria': 'Set review status',
      'overview.reviewSaved': 'Review status updated: {state} (review #{n})',
      'error.review': 'Failed to save review status: {message}',
      'overview.collectionsLabel': 'Collections:',
      'overview.collectionsPlaceholder': 'Comma separated, e.g. deep learning, paper reading; press Enter to save…',
      'overview.collectionsAria': 'Edit collections',
      'overview.saveCollections': 'Save collections',
      'overview.noCollections': 'No collections yet',
      'error.saveCollections': 'Failed to save collections: {message}',
      'library.collectionFilterAria': 'Filter by collection',
      'library.collection.all': 'All collections',
      'library.collection.label': 'Collection: {name}',
      'library.reviewFilterAria': 'Filter by review status',
      'library.review.any': 'All review statuses',
      'st.importPackTitle': 'Import knowledge pack',
      'st.importPackHint':
        'Paste a knowledge-pack directory (containing manifest.json and videos/). Only summaries, notes, flashcards and quiz text are imported — never transcripts, media or cookies. Existing videos are skipped by default.',
      'st.importPackPlaceholder': 'Knowledge-pack directory, e.g. ~/.dsh/vidglean/exports/knowledge-pack-…',
      'st.importPackAria': 'Knowledge-pack directory',
      'st.importPackBtn': 'Import knowledge pack',
      'st.importPackBusy': 'Importing…',
      'st.importPackOverwrite': 'Overwrite existing videos (keeps local tags, collections, favorite and review status)',
      'st.importPackMerge': 'Merge (dedupe, keep local conflicts)',
      'st.importPackNeedDir': 'Enter a knowledge-pack directory first',
      'st.importPackDone': 'Knowledge pack imported: {imported} imported, {skipped} skipped, {errors} failed',
      'st.importPackErrors': 'Failed items: {detail}',
      'error.importPack': 'Failed to import knowledge pack: {message}',
      'markdown.jumpTo': 'Jump to {ts}',
      'error.code.jobConflict': 'Another job is already running. Wait for it to finish or cancel it first.',
      'error.code.metaLockTimeout': 'Timed out waiting for the metadata write lock. Please try again.',
      'error.code.badSetting': 'This setting is not supported. Refresh and try again.',
      'error.code.bodyTooLarge': 'The request body is too large.',
      'error.code.jobInterrupted': 'The plugin process restarted and the task was interrupted; you can resubmit it.',
      'error.code.noLlm': 'No model service is available in this profile.',
      'error.code.noModel': 'No default model is available. Choose a model in DSH first.',
      'jobs.interrupted': 'The previous task was interrupted by a plugin restart; you can resubmit it.',
      'home.title': 'Study home',
      'home.eyebrow': 'My study desk',
      'home.stat.videos': 'Videos',
      'home.stat.cards': 'Flashcards',
      'home.stat.quiz': 'Quiz questions',
      'home.stat.chapters': 'Chapters',
      'home.stat.concepts': 'Concepts',
      'home.stat.reviews': 'Reviews',
      'home.queueTitle': "Today's review",
      'home.queueHint': 'SM-2 spaced repetition: due items first (due now → due soon); legacy records without a due date fall back to state order.',
      'home.stat.dueToday': 'Due today',
      'home.queueEmpty': 'No flashcards or quiz questions to review yet.',
      'home.reviewActivity': 'Review activity (last 14 days)',
      'home.reviewToday': 'Today {n}',
      'home.review7d': 'Last 7 days {n}',
      'home.reason.new': 'New',
      'home.reason.due': 'Due',
      'home.reason.stale': 'Stale',
      'home.cardsN': '{n} cards',
      'home.quizN': '{n} questions',
      'home.reviewNow': 'Review',
      'home.recentTitle': 'Recently updated',
      'home.conceptTitle': 'Concept index',
      'home.conceptHint': 'Concepts collected across your videos; open the source to jump to its notes.',
      'home.crossVideos': 'In {n} videos',
      'home.fromVideo': 'Source: {title}',
      'home.showAll': 'Show all ({n})',
      'home.showLess': 'Show less',
      'home.open': 'Knowledge home',
      'home.emptyHint': 'Paste a Bilibili or YouTube link above and click Learn to start.',
      'player.label': 'Video player',
      'player.audioLabel': 'Audio player',
      'player.hint': 'Click a timestamp in the text to jump straight to that point.',
      'yt.freeHint':
        "Most public videos work without signing in: paste a link and click Learn. Only bot checks, private or members-only videos need your browser's YouTube sign-in.",
      'yt.browserLabel': 'Read YouTube sign-in from a browser',
      'yt.browserNone': 'None (public videos only)',
      'yt.chromeLogin': 'Sign in to YouTube with Chrome',
      'yt.chromeLoginHint':
        'Opens a separate Chrome window with a throwaway profile (your normal browser and sign-ins are untouched). Sign in to Google/YouTube there; the cookies are saved automatically and the window closes.',
      'yt.chromeLoginWaiting': 'Sign in to YouTube in the Chrome window that opened… it will be saved automatically.',
      'yt.chromeLoginOpening': 'Opening the Chrome sign-in window…',
      'yt.chromeLoginSaving': 'Signed in — saving cookies…',
      'yt.chromeLoginDone': '✅ Imported YouTube sign-in from the Chrome window ({n} cookies)',
      'yt.chromeLoginCancel': 'Cancel sign-in window',
      'yt.chromeLoginCanceled': 'Chrome sign-in window closed.',
      'yt.chromeLoginClosed': 'The Chrome sign-in window was closed.',
      'yt.chromeLoginExpired': 'The sign-in window timed out; please try again.',
      'yt.chromeLoginNoBrowser': 'Chrome or Edge was not found. Install Chrome, or import cookies.txt below.',
      'yt.chromeLoginFail': 'Chrome sign-in did not finish: {message}',
      'yt.browserHint':
        "Older Chrome/Edge or Firefox can be read directly by yt-dlp; new Chrome/Edge v20 cookies cannot (prefer 'Sign in to YouTube with Chrome' above). A cookies.txt file wins when both exist.",
      'yt.browserTestBtn': 'Test with this browser',
      'yt.testOkBrowser': 'Cookies read from {browser}; YouTube reachable ({ms} ms): {title}',
      'error.code.cookieDbLocked':
        "Could not read the browser's cookie database: the browser is running and holds a lock. Quit it completely (including tray/background) and retry, switch to Firefox, or import cookies.txt.",
      'error.code.cookieDecrypt':
        "Could not read the browser's cookies: new Chrome/Edge use v20 App-Bound encryption that yt-dlp cannot decrypt (quitting the browser does not help). Use 'Sign in to YouTube with Chrome' or import cookies.txt.",
      'error.code.cookieDbMissing':
        "Could not find this browser's cookie database: it may not be installed or was never opened. Pick a browser you have signed in to YouTube with, or import cookies.txt.",
      'error.code.youtubeBot':
        'YouTube asked to confirm you are not a bot. In Settings → YouTube choose a browser to read cookies from, or import cookies.txt, or change the proxy.',
      'error.code.youtubePrivate': 'This is a private video and requires sign-in: read cookies from a browser or import cookies.txt.',
      'error.code.youtubeMembers': 'Members-only video: it needs cookies from an account with a channel membership.',
      'kb.back': '← Back to video learning',
      'kb.eyebrow': 'Semantic knowledge base',
      'kb.title': 'Knowledge base',
      'kb.subtitle': 'Semantic search across every transcript, note and quiz: embeddings find passages by meaning, fused with BM25 keywords.',
      'kb.open': 'Knowledge base →',
      'kb.tablistAria': 'Knowledge base sections',
      'kb.tab.search': 'Search',
      'kb.tab.ask': 'Ask',
      'kb.tab.data': 'Index & data',
      'kb.refresh': 'Refresh',
      'kb.loadFail': 'Could not load the knowledge base: {message}',
      'kb.reindex': 'Rebuild vector index',
      'kb.reindexing': 'Building the vector index…',
      'kb.reindexFail': 'Rebuild failed: {message}',
      'kb.reindexDone': 'Index built: {chunks} chunks, {embedded} newly embedded, {reused} reused, dimension {dim}.',
      'kb.status.ready': 'Semantic search ready',
      'kb.status.partial': 'Index needs a rebuild',
      'kb.status.offline': 'Embedding service unreachable',
      'kb.status.disabled': 'Semantic search is off',
      'kb.status.noindex': 'No vector index yet',
      'kb.status.modelMissing': 'Model {model} is not installed',
      'kb.stat.videos': 'Videos',
      'kb.stat.chunks': 'Searchable chunks',
      'kb.stat.embedded': 'Embedded',
      'kb.stat.dim': 'Vector dim',
      'kb.stat.bytes': 'Index size',
      'kb.search.placeholder': 'Describe what you are looking for, e.g. how is the learning rate tuned?',
      'kb.search.aria': 'Search the knowledge base',
      'kb.search.button': 'Search',
      'kb.search.busy': 'Searching…',
      'kb.search.modeAria': 'Search mode',
      'kb.search.mode.auto': 'Hybrid',
      'kb.search.mode.semantic': 'Semantic',
      'kb.search.mode.keyword': 'Keyword',
      'kb.search.hint.auto': 'Cosine similarity fused with BM25 keyword ranking',
      'kb.search.hint.semantic': 'Embedding cosine similarity only',
      'kb.search.hint.keyword': 'BM25 keywords only — no embedding call',
      'kb.search.summary': '{n} results for “{q}” · {mode} · {ms} ms',
      'kb.search.degraded': 'Semantic search is unavailable; fell back to keywords: {reason}',
      'kb.search.none': 'No matching passages.',
      'kb.search.noneHint': 'Try rephrasing, or switch to Keyword mode.',
      'kb.search.emptyTitle': 'Ask a question to search the whole knowledge base',
      'kb.search.emptySub': 'Searches transcripts, notes, concepts, flashcards, quizzes and summaries — every hit jumps to its moment in the video.',
      'kb.search.samples': 'Try',
      'kb.search.sample1': 'What are the core concepts?',
      'kb.search.sample2': 'What are the common pitfalls?',
      'kb.search.sample3': 'What is this video about?',
      'kb.search.fail': 'Search failed: {message}',
      'kb.result.jump': 'Open in video',
      'kb.result.semantic': 'Semantic {n}',
      'kb.result.lexical': 'Keyword {n}',
      'kb.result.openTitle': 'Open the video at this timestamp',
      'kb.result.kind.transcript': 'Transcript',
      'kb.result.kind.notes': 'Notes',
      'kb.result.kind.concept': 'Concept',
      'kb.result.kind.card': 'Flashcard',
      'kb.result.kind.quiz': 'Quiz',
      'kb.result.kind.summary': 'Summary',
      'kb.result.kind.meta': 'Metadata',
      'kb.ask.desc': 'Semantic retrieval finds the evidence, then the model answers with numbered, timestamped citations.',
      'kb.ask.placeholder': 'Ask across the library, e.g. what learning methods do these videos share?',
      'kb.ask.aria': 'Ask the library',
      'kb.ask.button': 'Ask',
      'kb.ask.busy': 'Retrieving and answering…',
      'kb.ask.empty': 'The answer appears here with its source videos and timestamps.',
      'kb.ask.cites': 'Citations ({n})',
      'kb.ask.sources': 'Sources ({n})',
      'kb.ask.fail': 'Ask failed: {message}',
      'kb.ask.retrieval': 'Retrieval: {mode}',
      'kb.data.storageTitle': 'Where your data lives',
      'kb.data.storageDesc': 'Your study material lives in library/ and is the source of truth. The vector index is a rebuildable cache — deleting it loses no study data.',
      'kb.data.pathRoot': 'Data root',
      'kb.data.pathLibrary': 'Study library (source of truth)',
      'kb.data.pathEmbed': 'Vector index (cache, safe to delete)',
      'kb.data.pathSearch': 'Keyword index (cache)',
      'kb.data.pipelineTitle': 'How retrieval works',
      'kb.data.pipeline1': "Each video's transcript, notes, concepts, flashcards, quiz and summary are split into ~420-character chunks.",
      'kb.data.pipeline2': 'An Ollama embedding model turns each chunk into a vector stored in cache/embeddings/<video id>.json as base64 Float32 — never inside meta.json.',
      'kb.data.pipeline3': 'Your question is embedded too and ranked by cosine similarity; Hybrid mode adds a BM25 keyword bonus (up to +0.08) and appends keyword-only hits.',
      'kb.data.pipeline4':
        'Chunks whose content hash is unchanged are not re-embedded; switching models or pressing Rebuild recomputes. If Ollama is unreachable, search falls back to keywords.',
      'kb.data.videoTitle': 'Indexed videos',
      'kb.data.colVideo': 'Video',
      'kb.data.colChunks': 'Chunks',
      'kb.data.colEmbedded': 'Embedded',
      'kb.data.colDim': 'Dim',
      'kb.data.colModel': 'Model',
      'kb.data.colUpdated': 'Updated',
      'kb.data.needReindex': 'Needs rebuild',
      'kb.data.noVideos': 'The library is empty — add a video from Video learning first.',
      'kb.data.settingsTitle': 'Embedding settings',
      'kb.data.provider': 'Provider',
      'kb.data.providerOllama': 'Ollama (local)',
      'kb.data.providerOff': 'Off (keyword search only)',
      'kb.data.baseUrl': 'Ollama URL',
      'kb.data.model': 'Embedding model',
      'kb.data.save': 'Save settings',
      'kb.data.saved': 'Saved — refreshing index status…',
      'kb.data.saveFail': 'Save failed: {message}',
      'kb.data.modelHint': 'Pull the model in Ollama first (e.g. ollama pull qwen3-embedding:0.6b); switching models requires a rebuild.',
      'kb.data.probe': 'Ollama probe: {ms} ms',
      'kb.data.indexEmpty': 'No vector index yet — press Rebuild vector index. With Ollama and the model installed it takes a few seconds.',
      'kb.cover.label': 'Vector coverage',
      'kb.status.reindexNeeded': '{n} video(s) need reindexing',
      'kb.ask.ai': 'AI answer',
      'kb.ask.sampleTitle': 'Try asking',
      'kb.ask.sample1': 'What study methods do these videos mention?',
      'kb.ask.sample2': "What is TextFold's folding level?",
      'kb.ask.sample3': 'How do I tune the learning rate?',
      'kb.data.pathHint': 'Original material is read-only; cache/embeddings is a disposable, rebuildable derived cache.',
      'kb.filter.aria': 'Limit the search scope',
      'kb.filter.platformAria': 'Filter the knowledge base by platform',
      'kb.filter.tagAria': 'Filter the knowledge base by tag',
      'kb.filter.allTags': 'All tags',
      'kb.filter.clear': 'Clear filters',
      'progress.phase.reindex': 'Building search index',
      'jobs.historyTitle': 'Task history',
      'jobs.empty': 'No tasks yet',
      'jobs.loading': 'Loading tasks…',
      'jobs.refresh': 'Refresh',
      'jobs.clear': 'Clear finished',
      'jobs.clearConfirmTitle': 'Clear finished tasks?',
      'jobs.clearConfirmDesc': 'This removes {n} finished task records. Running tasks are not affected.',
      'jobs.clearConfirm': 'Clear',
      'jobs.cleared': 'Removed {n} task records',
      'jobs.startedAt': 'Started {time}',
      'jobs.logs': 'Logs ({n})',
      'jobs.status.running': 'Running',
      'jobs.status.done': 'Done',
      'jobs.status.error': 'Failed',
      'jobs.status.cancelled': 'Cancelled',
      'jobs.status.interrupted': 'Interrupted',
      'jobs.action.summary': 'AI summary',
      'jobs.action.notes': 'Notes',
      'jobs.action.cards': 'Flashcards',
      'jobs.action.quiz': 'Quiz',
      'jobs.action.export': 'Export',
      'jobs.action.delete': 'Delete',
      'jobs.action.ingest': 'Transcribe',
      'jobs.action.learn': 'Learn',
      'jobs.action.ask': 'Q&A',
      'jobs.action.askAll': 'Library Q&A',
      'jobs.action.reindex': 'Rebuild index',
    };

    /* ---------------- client i18n ----------------
     * ZH/EN dictionaries live in lib/i18n-zh.js and lib/i18n-en.js. The active
     * translator is the module-scope `t`; panel-apply.js binds it from
     * ctx.locale.bind(NS) (a stable reference that reads the live locale). When no
     * locale service is available (legacy tests, standalone preview) `t` falls
     * back to the zh dictionary so the UI keeps its original Chinese copy.
     */
    const I18N_NS = 'dsh-vidglean';

    /**
     * @param {unknown} [text]
     * @param {VgI18nParams} [params]
     * @returns {unknown}
     */
    function interpolate(text, params) {
      if (text === null || text === undefined) return text;
      const s = String(text);
      if (!params) return s;
      return s.replace(/\{(\w+)\}/g, (m, name) => {
        const v = params[name];
        return v === undefined || v === null ? m : String(v);
      });
    }

    /** Translate with the zh dictionary only (no locale service).
     * @param {string} key
     * @param {VgI18nParams} [params]
     * @returns {string}
     */
    function fallbackT(key, params) {
      const s = /** @type {Record<string, string | undefined>} */ (ZH)[key];
      return /** @type {string} */ (interpolate(typeof s === 'string' ? s : key, params));
    }

    /** @type {VgTranslate} */
    let t = fallbackT;

    /**
     * @param {((key: string, params?: VgI18nParams) => unknown) | null} [fn]
     */
    function setTranslator(fn) {
      t = typeof fn === 'function' ? /** @type {VgTranslate} */ (fn) : fallbackT;
    }

    /** Bind the active translator to the DSH Client locale service (or fall back to zh).
     * @param {VgLocale | null | undefined} locale
     */
    function bindLocale(locale) {
      /** @type {VgBoundTranslate | null | undefined} */
      let bound = null;
      try {
        if (locale && typeof locale.bind === 'function') bound = locale.bind(I18N_NS);
      } catch (e) {
        bound = null;
      }
      if (typeof bound !== 'function') {
        setTranslator(null);
        return;
      }
      const reader = /** @type {VgBoundTranslate} */ (bound);
      setTranslator(
        /** @param {string} key @param {VgI18nParams} [params] */ (key, params) => {
          let s;
          try {
            s = reader(key, params);
          } catch (e) {
            s = undefined;
          }
          if (typeof s !== 'string' || s === '' || s === key) return fallbackT(key, params);
          return s;
        }
      );
    }

    /* ---------------- HTTP helpers ---------------- */
    // Host errors carry a stable machine-readable `code` (e.g. JOB_CONFLICT). Keep it on the
    // thrown Error so the UI can localize the message instead of showing the host's Chinese text.
    /**
     * @param {VgApiEnvelope | null | undefined} json
     * @param {Pick<Response, 'status'>} res
     * @returns {VgError}
     */
    function apiFailure(json, res) {
      const err = /** @type {VgError} */ (new Error((json && json.error) || 'HTTP ' + res.status));
      if (json && json.code) err.code = json.code;
      err.status = res.status;
      return err;
    }
    /**
     * @param {string} path
     * @returns {Promise<unknown>}
     */
    async function apiGet(path) {
      const res = await fetch(API + '/' + path, { headers: { accept: 'application/json' } });
      const json = /** @type {VgApiEnvelope} */ (await res.json().catch(() => ({ ok: false, error: 'bad json' })));
      if (!json.ok) throw apiFailure(json, res);
      return json.value;
    }
    /**
     * @param {string} path
     * @param {Record<string, unknown>} [body]
     * @returns {Promise<unknown>}
     */
    async function apiPost(path, body) {
      const res = await fetch(API + '/' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
      const json = /** @type {VgApiEnvelope} */ (await res.json().catch(() => ({ ok: false, error: 'bad json' })));
      if (!json.ok) throw apiFailure(json, res);
      return json.value;
    }
    // Stable host error codes the client renders in the active UI locale. Anything else
    // falls back to the host's own message (usually already user-readable).
    /** @type {Record<VgHostErrorCode, string>} */
    const HOST_ERROR_KEYS = {
      JOB_CONFLICT: 'error.code.jobConflict',
      META_LOCK_TIMEOUT: 'error.code.metaLockTimeout',
      BAD_SETTING: 'error.code.badSetting',
      BODY_TOO_LARGE: 'error.code.bodyTooLarge',
      JOB_INTERRUPTED: 'error.code.jobInterrupted',
      NO_LLM: 'error.code.noLlm',
      NO_MODEL: 'error.code.noModel',
      YOUTUBE_COOKIE_DB_LOCKED: 'error.code.cookieDbLocked',
      YOUTUBE_COOKIE_DECRYPT: 'error.code.cookieDecrypt',
      YOUTUBE_COOKIE_DB_MISSING: 'error.code.cookieDbMissing',
      YOUTUBE_BOT: 'error.code.youtubeBot',
      YOUTUBE_PRIVATE: 'error.code.youtubePrivate',
      YOUTUBE_MEMBERS: 'error.code.youtubeMembers',
    };
    /** Localize a caught error: known host error codes use the dictionary; otherwise keep the message.
     * @param {unknown} [e]
     */
    function errorText(e) {
      const err = /** @type {VgErrorLike | null | undefined} */ (e && typeof e === 'object' ? e : null);
      const code = err ? err.code : '';
      if (code && Object.hasOwn(HOST_ERROR_KEYS, code)) return t(HOST_ERROR_KEYS[/** @type {VgHostErrorCode} */ (code)]);
      return String((err && err.message) || e || '');
    }

    /* ---------------- shared formatting helpers ---------------- */
    /**
     * @param {string | null | undefined} p
     */
    const platformLabel = (p) => (p === 'youtube' ? t('platform.youtube') : p === 'bilibili' ? t('platform.bilibili') : p ? t('platform.otherSite') : t('platform.other'));
    /**
     * @param {string | null | undefined} p
     */
    const platformClass = (p) => (p === 'youtube' ? 'yt' : p === 'bilibili' ? 'bili' : 'gen');
    /**
     * @param {number | string | null | undefined} s
     */
    const clock = (s) => {
      s = Math.max(0, Math.round(Number(s) || 0));
      const h = Math.floor(s / 3600),
        m = Math.floor((s % 3600) / 60),
        x = s % 60;
      return (h ? h + ':' : '') + String(m).padStart(2, '0') + ':' + String(x).padStart(2, '0');
    };
    /**
     * @param {string} t
     */
    const tsToSec = (t) => {
      const p = t.split(':').map(Number);
      const a = /** @type {number} */ (p[0]),
        b = /** @type {number} */ (p[1]),
        c = /** @type {number} */ (p[2]);
      return p.length === 3 ? a * 3600 + b * 60 + c : a * 60 + b;
    };
    /** Only plain http(s) URLs may become clickable/openable targets (no javascript:/data:).
     * @param {unknown} u
     */
    const isHttpUrl = (u) => typeof u === 'string' && /^https?:\/\//i.test(u.trim());
    /** True while an IME (e.g. Chinese composition) is active: Enter confirms the candidate, not the form.
     * @param {{ isComposing?: boolean | undefined, nativeEvent?: { isComposing?: boolean | undefined } | null | undefined } | null | undefined} e
     */
    const isImeComposing = (e) => Boolean(e && (e.isComposing || (e.nativeEvent && e.nativeEvent.isComposing)));
    /** Keyboard activation helper for role=button elements: Enter or Space.
     * @param {{ key?: string | undefined } | null | undefined} e
     */
    const isActivationKey = (e) => Boolean(e && (e.key === 'Enter' || e.key === ' '));
    /* ---- shared ARIA tab machinery: ids, selected state and arrow/Home/End keys ---- */
    /**
     * @param {string} group
     * @param {string} key
     */
    const tabId = (group, key) => 'vg-' + group + '-tab-' + key;
    /**
     * @param {string} group
     */
    const tabPanelId = (group) => 'vg-' + group + '-panel';
    /** Text keys for an ARIA tab button: roving tabindex + selection + controls + keyboard.
     * @param {string} group
     * @param {string} key
     * @param {boolean} selected
     * @param {string[]} keys
     * @param {(key: string) => void} activate
     * @param {Record<string, unknown>} [extra]
     */
    function tabButtonProps(group, key, selected, keys, activate, extra) {
      return {
        type: 'button',
        role: 'tab',
        id: tabId(group, key),
        'aria-selected': Boolean(selected),
        'aria-controls': tabPanelId(group),
        tabIndex: selected ? 0 : -1,
        onClick: () => activate(key),
        onKeyDown: /** @param {VgKeyEvent} [ev] */ (ev) => tabKeyDown(ev, group, keys, key, activate),
        ...extra,
      };
    }
    /** ArrowLeft/ArrowRight wrap, Home/End jump: activate the tab and move focus to it.
     * @param {VgKeyEvent | null | undefined} ev
     * @param {string} group
     * @param {string[]} keys
     * @param {string} activeKey
     * @param {(key: string) => void} activate
     */
    function tabKeyDown(ev, group, keys, activeKey, activate) {
      if (!ev || !keys || !keys.length) return false;
      const i = Math.max(0, keys.indexOf(activeKey));
      let next = -1;
      if (ev.key === 'ArrowRight') next = (i + 1) % keys.length;
      else if (ev.key === 'ArrowLeft') next = (i - 1 + keys.length) % keys.length;
      else if (ev.key === 'Home') next = 0;
      else if (ev.key === 'End') next = keys.length - 1;
      else return false;
      if (typeof ev.preventDefault === 'function') ev.preventDefault();
      const key = /** @type {string} */ (keys[next]);
      activate(key);
      try {
        if (typeof document !== 'undefined' && document && typeof document.getElementById === 'function') {
          const el = document.getElementById(tabId(group, key));
          if (el && typeof el.focus === 'function') el.focus();
        }
      } catch (e) {}
      return true;
    }
    /* The study view mounts an in-page player when the current video has local media.
     * state.js registers the active player here on every render so timestamp chips can
     * seek it; a player-less video (imported pack, media removed) still opens the source URL. */
    /** @type {VgActivePlayer | null} */
    let activePlayer = null;

    /**
     * @param {VgMeta | null | undefined} meta
     * @param {number | null | undefined} [sec]
     */
    function openAt(meta, sec) {
      const f = meta && meta.files && typeof meta.files === 'object' ? meta.files : null;
      const hasMedia = Boolean(f && (f.mp4 || f.video || f.audio));
      if (hasMedia && activePlayer && activePlayer.id && meta && activePlayer.id === meta.id) {
        activePlayer.seek(sec);
        return;
      }
      if (!meta || typeof meta.url !== 'string' || !isHttpUrl(meta.url)) return;
      const url = meta.url.trim() + (meta.url.includes('?') ? '&' : '?') + 't=' + Math.floor(sec || 0);
      try {
        window.open(url, '_blank', 'noopener');
      } catch (e) {}
    }

    /**
     * @param {number | string | null | undefined} n
     */
    function fmtBytes(n) {
      n = /** @type {number} */ (Number(n) || 0);
      if (n >= 1073741824) return (n / 1073741824).toFixed(2) + ' GB';
      if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
      if (n >= 1024) return Math.round(n / 1024) + ' KB';
      return n + ' B';
    }

    /* review states: canonical order shared by the overview control and library filter */
    /** @type {string[]} */
    const REVIEW_STATES = ['new', 'learning', 'reviewed', 'mastered'];

    /** Normalize a meta.review record (legacy metas have none) -> { state, count, lastReviewedAt }.
     * Also accepts a library summary (state / reviewCount / lastReviewedAt).
     * @param {VgReviewSource | null | undefined} [raw]
     * @returns {VgReviewRecord}
     */
    function reviewOf(raw) {
      const r = /** @type {VgReviewSource} */ (raw && typeof raw === 'object' ? raw : {});
      const state = typeof r.state === 'string' && REVIEW_STATES.includes(r.state) ? r.state : 'new';
      const rawCount = r.count !== undefined ? r.count : r.reviewCount;
      const count = Number(rawCount) > 0 ? Math.trunc(Number(rawCount)) : 0;
      return { state, count, lastReviewedAt: typeof r.lastReviewedAt === 'string' && r.lastReviewedAt ? r.lastReviewedAt : null };
    }

    /* collection paths: 'A/B' is a child path under 'A'; used to group the filter dropdowns */
    /**
     * @param {string[]} paths
     * @returns {Array<{ label: string, options: string[] }>}
     */
    function groupCollections(paths) {
      const seen = new Set();
      const roots = new Map();
      for (const raw of paths) {
        const path = String(raw || '').trim();
        if (!path || seen.has(path)) continue;
        seen.add(path);
        const parts = path.split('/').filter(Boolean);
        let level = roots;
        let acc = '';
        for (const part of parts) {
          acc = acc ? acc + '/' + part : part;
          if (!level.has(acc)) level.set(acc, new Map());
          level = level.get(acc);
        }
      }
      const out = [];
      for (const [rootPath, kids] of roots) {
        const options = [rootPath];
        /** @param {Map<string, unknown>} m */
        const walk = (m) => {
          for (const [full, child] of m) {
            options.push(full);
            walk(/** @type {Map<string, unknown>} */ (child));
          }
        };
        walk(kids);
        out.push({ label: rootPath.split('/').pop() || rootPath, options });
      }
      return out.sort((a, b) => a.label.localeCompare(b.label));
    }

    /* settings panes: [key, labelKey]; labels are resolved at render time so locale switches apply */
    /** @type {Array<[string, string]>} */
    const SETTINGS_TABS = [
      ['bili', 'settings.tab.bili'],
      ['youtube', 'settings.tab.youtube'],
      ['transcribe', 'settings.tab.transcribe'],
      ['storage', 'settings.tab.storage'],
    ];

    /* ---------------- markdown renderers ---------------- */
    /**
     * @param {string | number | null | undefined} text
     * @param {VgMeta | null | undefined} meta
     */
    function renderInline(text, meta) {
      const parts = String(text).split(/(\[(?:\d{1,2}:)?\d{2}:\d{2}\]|`[^`]+`|\*\*[^*]+\*\*)/g);
      return parts.map((p, i) => {
        if (!p) return null;
        if (/^\[(?:\d{1,2}:)?\d{2}:\d{2}\]$/.test(p)) {
          const sec = tsToSec(p.slice(1, -1));
          return h('button', { key: i, type: 'button', className: 'vg-ts vg-ts-btn', title: t('markdown.jumpTo', { ts: p }), onClick: () => openAt(meta, sec) }, p);
        }
        if (p.startsWith('`') && p.endsWith('`')) return h('code', { key: i }, p.slice(1, -1));
        if (p.startsWith('**') && p.endsWith('**')) return h('strong', { key: i }, p.slice(2, -2));
        return h(React.Fragment, { key: i }, p);
      });
    }

    /** @param {VgMarkdownProps} _p */
    function Markdown({ text, meta }) {
      if (!text) return null;
      const lines = String(text).split(/\r?\n/);
      /** @type {import('react').ReactElement[]} */
      const out = [];
      /** @type {string[]} */
      let list = [];
      let ol = false;
      const flush = () => {
        if (!list.length) return;
        const tag = ol ? 'ol' : 'ul';
        out.push(
          h(
            tag,
            { key: 'l' + out.length },
            list.map((t, i) => h('li', { key: i }, renderInline(t, meta)))
          )
        );
        list = [];
      };
      for (let i = 0; i < lines.length; i++) {
        const line = /** @type {string} */ (lines[i]).trim();
        if (!line) {
          flush();
          continue;
        }
        const hm = line.match(/^(#{1,4})\s+(.*)$/);
        if (hm) {
          flush();
          const level = Math.min(3, /** @type {string} */ (hm[1]).length + 1);
          out.push(h('h' + level, { key: 'h' + i }, renderInline(hm[2], meta)));
          continue;
        }
        if (/^[-*]\s+/.test(line)) {
          ol = false;
          list.push(line.replace(/^[-*]\s+/, ''));
          continue;
        }
        if (/^\d+[.、)]\s+/.test(line)) {
          ol = true;
          list.push(line.replace(/^\d+[.、)]\s+/, ''));
          continue;
        }
        if (/^\|/.test(line) && /^\|?\s*:?-{2,}/.test((lines[i + 1] || '').trim())) {
          flush();
          /**
           * @param {string} l
           * @returns {string[]}
           */
          const cells = (l) =>
            l
              .replace(/^\||\|$/g, '')
              .split('|')
              .map(/** @param {string} c */ (c) => c.trim());
          const head = cells(line);
          const rows = [];
          i += 2;
          while (i < lines.length && /^\|/.test(/** @type {string} */ (lines[i]).trim())) {
            rows.push(cells(/** @type {string} */ (lines[i]).trim()));
            i++;
          }
          i--;
          const th = head.map(
            /** @param {string} c @param {number} j */ (c, j) =>
              h('th', { key: j, style: { border: '1px solid var(--dsw-alias-border-l2)', padding: '5px 8px', textAlign: 'left' } }, c)
          );
          const trs = rows.map((r, ri) =>
            h(
              'tr',
              { key: ri },
              r.map(
                /** @param {string} c @param {number} j */ (c, j) =>
                  h('td', { key: j, style: { border: '1px solid var(--dsw-alias-border-l2)', padding: '5px 8px' } }, renderInline(c, meta))
              )
            )
          );
          out.push(
            h(
              'div',
              { key: 'tb' + i, style: { overflowX: 'auto', margin: '10px 0' } },
              h('table', { style: { borderCollapse: 'collapse', fontSize: '12px' } }, h('thead', null, h('tr', null, th)), h('tbody', null, trs))
            )
          );
          continue;
        }
        flush();
        out.push(h('p', { key: 'p' + i }, renderInline(line, meta)));
      }
      flush();
      return h('div', { className: 'vg-doc' }, out);
    }

    /* ---------------- state container ----------------
     * useStudyState owns every piece of React state, all refs, the data
     * loaders and the list data effect. Action closures come from two pure
     * factories (video-actions.js, settings-actions.js) that receive
     * the current render values through one object and return the handlers.
     */
    function useStudyState() {
      const [status, setStatus] = useState(/** @type {VgStatus | null} */ (null));
      const [library, setLibrary] = useState(/** @type {VgLibraryItem[]} */ ([]));
      const [current, setCurrent] = useState(/** @type {VgVideo | null} */ (null));
      const [tab, setTab] = useState('overview');
      const [url, setUrl] = useState('');
      const [busy, setBusy] = useState('');
      const [activeJobId, setActiveJobId] = useState('');
      const [logs, setLogs] = useState(/** @type {string[]} */ ([]));
      const [error, setError] = useState('');
      const [flashOpen, setFlashOpen] = useState(/** @type {VgFlashOpen} */ ({}));
      const [quizShow, setQuizShow] = useState(/** @type {VgQuizShow} */ ({}));
      const [question, setQuestion] = useState('');
      const [askBusy, setAskBusy] = useState(false);
      const [settings, setSettings] = useState(
        /** @type {VgSettings} */ ({
          hasCookie: false,
          hasYoutubeCookies: false,
          youtubeProxy: '',
          youtubeMaxHeight: 720,
          genericProxy: '',
          genericMaxHeight: 720,
          youtubeBrowser: '',
          asrModel: 'small',
          language: 'zh',
          keepMedia: true,
          cookie: '',
        })
      );
      const [settingsMsg, setSettingsMsg] = useState('');
      const [settingsTab, setSettingsTab] = useState('bili');
      const [account, setAccount] = useState(/** @type {VgAccount | null} */ (null));
      const [storage, setStorage] = useState(/** @type {VgStorage | null} */ (null));
      const [ytCookieText, setYtCookieText] = useState('');
      const [ytTestMsg, setYtTestMsg] = useState('');
      const [ytTestBusy, setYtTestBusy] = useState(false);
      const [storageMsg, setStorageMsg] = useState('');
      const [importDir, setImportDir] = useState('');
      const [importOverwrite, setImportOverwrite] = useState(false);
      const [importMerge, setImportMerge] = useState(false);
      const [importBusy, setImportBusy] = useState(false);
      const [libFilter, setLibFilter] = useState('all');
      const [libStatus, setLibStatus] = useState('any');
      const [libTag, setLibTag] = useState('');
      const [libCollection, setLibCollection] = useState('');
      const [libReview, setLibReview] = useState('any');
      const [kbSearchHits, setKbSearchHits] = useState(/** @type {VgLibrarySearchHit[] | null} */ (null));
      const [kbSearchQ, setKbSearchQ] = useState('');
      const [kbSearchBusy, setKbSearchBusy] = useState(false);
      const [tagEdit, setTagEdit] = useState('');
      const [collectionEdit, setCollectionEdit] = useState('');
      const [reviewBusy, setReviewBusy] = useState(false);
      const [favBusy, setFavBusy] = useState(false);
      const [packBusy, setPackBusy] = useState(false);
      const [packMsg, setPackMsg] = useState('');
      const [partial, setPartial] = useState(/** @type {VgPartial | null} */ (null));
      const [libQuery, setLibQuery] = useState('');
      const [qr, setQr] = useState(/** @type {VgQrResponse | null} */ (null));
      const [qrMsg, setQrMsg] = useState('');
      const [qrLeft, setQrLeft] = useState(0);
      const [jobProgress, setJobProgress] = useState(/** @type {VgProgress | null} */ (null));
      const [dialog, setDialog] = useState(/** @type {VgDialogState | null} */ (null));
      const [home, setHome] = useState(/** @type {VgHomeData | null} */ (null));
      const [seek, setSeek] = useState(/** @type {VgSeek | null} */ (null));
      const [homeAll, setHomeAll] = useState(false);
      const [ytLogin, setYtLogin] = useState(/** @type {VgYtLoginState | null} */ (null));
      const [ytLoginMsg, setYtLoginMsg] = useState('');
      const [ytLoginBusy, setYtLoginBusy] = useState(false);
      // Task history shown on the progress tab (GET /jobs?list=1, cleared via POST /jobs/clear).
      const [jobHistory, setJobHistory] = useState(/** @type {VgJobInfo[]} */ ([]));
      const [jobHistoryBusy, setJobHistoryBusy] = useState(false);
      const [jobHistoryMsg, setJobHistoryMsg] = useState('');
      const [jobHistoryErr, setJobHistoryErr] = useState('');
      const qrTimer = useRef(/** @type {number | null} */ (null));
      const qrTick = useRef(/** @type {number | null} */ (null));
      const pollRef = useRef(/** @type {number | null} */ (null));
      const aliveRef = useRef(true);
      const ytFileRef = useRef(/** @type {{ click: () => void } | null} */ (null));
      const ytLoginTimerRef = useRef(/** @type {number | null} */ (null));
      // Each Chrome sign-in window gets a session token: a stale poll/finish response must not resurrect state after cancel/reopen.
      const ytLoginSessionRef = useRef(0);
      const mediaRef = useRef(/** @type {HTMLMediaElement | null} */ (null));
      const dialogResolveRef = useRef(/** @type {VgResolveDialog | null} */ (null));
      // Latest-value refs for async callbacks: a closure from an earlier render
      // must not act on a video the user has already moved away from.
      const currentRef = useRef(/** @type {VgVideo | null} */ (null));
      // Synchronous in-flight lock + job token for runJob; askRef locks Q&A submits.
      const busyRef = useRef('');
      const jobRef = useRef(/** @type {VgJobToken | null} */ (null));
      const askRef = useRef(false);
      const openSeqRef = useRef(0);
      const searchSeqRef = useRef(0);
      // One interrupted-job notice per mount (GET /jobs is fetched once on mount).
      const jobNoticeRef = useRef(false);
      // Draft fields the user has edited but not saved yet (field -> true).
      // loadStatus merges host values field by field and must skip these.
      const settingsDirtyRef = useRef(/** @type {Record<string, boolean>} */ ({}));
      const settingsRef = useRef(settings);
      // QR polling session token (0 = no active session) and import in-flight lock.
      const qrSessionRef = useRef(0);
      const importRef = useRef(false);
      // One in-flight tag/collection save at a time (Enter and button share it).
      const tagSaveRef = useRef(false);
      currentRef.current = current;
      // The in-page player registers itself here so timestamp chips can seek it (openAt in format.js).
      activePlayer =
        current && current.meta
          ? { id: current.meta.id, seek: /** @param {number | null | undefined} [sec] */ (sec) => setSeek({ id: current.meta.id, sec: Math.max(0, Math.floor(Number(sec) || 0)) }) }
          : null;
      // Tracks the busy state across renders so a closure captured before another
      // action started still sees that a job is in flight.
      busyRef.current = busy;
      settingsRef.current = settings;

      const loadHome = useCallback(async () => {
        try {
          const data = await apiGet('knowledge-home');
          setHome(data && typeof data === 'object' && !Array.isArray(data) ? /** @type {VgHomeData} */ (data) : {});
        } catch (e) {
          // Older hosts without /knowledge-home still show the library fallback home.
          setHome(/** @param {VgHomeData | null} [prev] */ (prev) => (prev && typeof prev === 'object' ? prev : {}));
        }
      }, []);
      const refreshLibrary = useCallback(async () => {
        try {
          setLibrary(/** @type {VgLibraryItem[]} */ (await apiGet('library')));
        } catch (e) {}
        loadHome();
      }, []);
      const loadStatus = useCallback(
        /** @param {VgLoadStatusOptions} [opts] */ async (opts = {}) => {
          try {
            // Environment probing is cached on the host for 60s; explicit refresh asks for a fresh probe.
            const s = /** @type {VgStatus} */ (await apiGet('status' + (opts && opts.fresh ? '?fresh=1' : '')));
            setStatus(s);
            setSettings((p) => {
              // Credentials flags always follow the host. Each draft field is only
              // adopted when the user has no unsaved edit for it (editing the YouTube
              // proxy and then saving SESSDATA must not reset the proxy).
              const dirty = settingsDirtyRef.current;
              const next = { ...p, hasCookie: s.settings.hasCookie, hasYoutubeCookies: s.settings.hasYoutubeCookies };
              if (!dirty['youtubeProxy']) next.youtubeProxy = s.settings.youtubeProxy || '';
              if (!dirty['youtubeMaxHeight']) next.youtubeMaxHeight = s.settings.youtubeMaxHeight || 720;
              if (!dirty['genericProxy']) next.genericProxy = s.settings.genericProxy || '';
              if (!dirty['genericMaxHeight']) next.genericMaxHeight = s.settings.genericMaxHeight || 720;
              if (!dirty['perSite'] && s.settings.perSite !== undefined) next.perSite = s.settings.perSite || {};
              if (!dirty['youtubeBrowser']) next.youtubeBrowser = s.settings.youtubeBrowser || '';
              if (!dirty['asrModel']) next.asrModel = s.settings.asrModel;
              if (!dirty['language']) next.language = s.settings.language;
              if (!dirty['keepMedia']) next.keepMedia = s.settings.keepMedia;
              return next;
            });
          } catch (e) {
            setError(errorText(e));
          }
        },
        []
      );
      // Settings-view setter: marks the draft dirty when a draft field changes, so a
      // concurrent loadStatus does not clobber unsaved edits. Transient inputs (the
      // SESSDATA text field) are not a draft and must not freeze settings sync.
      /** @type {string[]} */
      const DRAFT_FIELDS = ['youtubeProxy', 'youtubeMaxHeight', 'genericProxy', 'genericMaxHeight', 'perSite', 'youtubeBrowser', 'asrModel', 'language', 'keepMedia'];
      const editSettings = useCallback(
        /** @param {VgSettingsUpdater} updater */ (updater) => {
          const prev = settingsRef.current || {};
          const next = typeof updater === 'function' ? updater(prev) : updater;
          if (next) {
            const dirty = settingsDirtyRef.current;
            const before = /** @type {Record<string, unknown>} */ (prev);
            const after = /** @type {Record<string, unknown>} */ (next);
            for (const k of DRAFT_FIELDS) if (after[k] !== before[k]) dirty[k] = true;
          }
          setSettings(updater);
        },
        []
      );
      const loadAccount = useCallback(async () => {
        try {
          setAccount(/** @type {VgAccount} */ (await apiGet('account')));
        } catch (e) {}
      }, []);
      const loadStorage = useCallback(async () => {
        try {
          setStorage(/** @type {VgStorage} */ (await apiGet('storage')));
        } catch (e) {}
      }, []);
      const prevTabRef = useRef('overview');
      // Where the in-app knowledge-base view returns to ("← Back to video learning").
      const kbReturnRef = useRef('overview');
      // Finished cross-video answer handed to KbApp after a mount-time job resume.
      const kbAskSeedRef = useRef(/** @type {VgAskSeed | null} */ (null));

      // Promise-based confirm dialog: replaces window.confirm so the prompt is
      // rendered in-page, focus-managed and styleable (see components/confirm-dialog.js).
      /**
       * @param {VgConfirmOptions} [opts]
       * @returns {Promise<boolean>}
       */
      function confirmDialog(opts) {
        const o = opts || {};
        return new Promise(
          /** @param {VgResolveDialog} resolve */ (resolve) => {
            const previous = dialogResolveRef.current;
            if (previous) {
              dialogResolveRef.current = null;
              try {
                previous(false);
              } catch (e) {}
            }
            dialogResolveRef.current = resolve;
            setDialog({
              title: o.title || t('dialog.defaultTitle'),
              description: o.description || '',
              confirmLabel: o.confirmLabel || t('dialog.defaultConfirm'),
              cancelLabel: o.cancelLabel || t('dialog.defaultCancel'),
              tone: o.tone || 'default',
              resolve,
            });
          }
        );
      }
      /**
       * @param {boolean} [ok]
       */
      function closeDialog(ok) {
        if (!dialog) return;
        if (dialogResolveRef.current === dialog.resolve) dialogResolveRef.current = null;
        setDialog(null);
        if (typeof dialog.resolve === 'function') dialog.resolve(Boolean(ok));
      }

      useEffect(() => {
        loadStatus();
        refreshLibrary();
        // Re-attach to a job the host is still running (e.g. after a panel reload).
        resumeOrphanJobs();
        return () => {
          aliveRef.current = false;
          if (pollRef.current) clearTimeout(pollRef.current);
          if (qrTimer.current) clearInterval(qrTimer.current);
          if (qrTick.current) clearInterval(qrTick.current);
          if (ytLoginTimerRef.current) clearInterval(ytLoginTimerRef.current);
          // Invalidate in-flight QR requests/polls so late responses do not set state.
          qrSessionRef.current++;
        };
      }, []);

      // Seek the mounted <video>/<audio> when a timestamp chip is clicked while it is playing.
      useEffect(() => {
        const el = mediaRef.current;
        if (!el || !seek || typeof el.currentTime !== 'number') return;
        try {
          el.currentTime = Math.max(0, Number(seek.sec) || 0);
          if (typeof el.play === 'function') {
            const p = el.play();
            if (p && typeof p.catch === 'function') p.catch(() => {});
          }
        } catch (e) {}
      }, [seek]);

      // Refresh the task history whenever the progress tab is opened (and only then).
      useEffect(() => {
        if (tab === 'progress') loadJobHistory();
      }, [tab]);

      const videoActions = createVideoActions({
        url,
        current,
        activeJobId,
        packBusy,
        favBusy,
        askBusy,
        question,
        tab,
        libQuery,
        libFilter,
        libTag,
        libCollection,
        reviewBusy,
        loadJobHistory,
        prevTabRef,
        pollRef,
        aliveRef,
        currentRef,
        busyRef,
        jobRef,
        askRef,
        openSeqRef,
        searchSeqRef,
        tagSaveRef,
        refreshLibrary,
        loadHome,
        loadStatus,
        loadAccount,
        loadStorage,
        setTab,
        setError,
        setLogs,
        setBusy,
        setActiveJobId,
        setCurrent,
        setLibrary,
        setFlashOpen,
        setQuizShow,
        setTagEdit,
        setCollectionEdit,
        setReviewBusy,
        setPackMsg,
        setPackBusy,
        setPartial,
        setUrl,
        setAskBusy,
        setQuestion,
        setKbSearchBusy,
        setKbSearchHits,
        setKbSearchQ,
        setFavBusy,
        setLibQuery,
        setJobProgress,
        confirmDialog,
      });
      const settingsActions = createSettingsActions({
        settings,
        ytCookieText,
        qrTimer,
        qrTick,
        settingsDirtyRef,
        settingsRef,
        qrSessionRef,
        importRef,
        ytLoginTimerRef,
        ytLoginSessionRef,
        loadStatus,
        loadAccount,
        loadStorage,
        refreshLibrary,
        setQr,
        setQrLeft,
        setQrMsg,
        setYtTestBusy,
        setYtTestMsg,
        setSettings,
        setYtLogin,
        setYtLoginMsg,
        setYtLoginBusy,
        ytLogin,
        ytLoginMsg,
        ytLoginBusy,
        setSettingsMsg,
        setYtCookieText,
        setStorageMsg,
        importDir,
        importOverwrite,
        importMerge,
        importBusy,
        setImportDir,
        setImportOverwrite,
        setImportMerge,
        setImportBusy,
        confirmDialog,
      });

      /* ---------------- cross-video Q&A + mount-time job re-attachment ----------------
       * These compose the job closures above with the shared busy/logs/progress state, so
       * they live here beside that state (video-actions.js is at its fragment line budget).
       */
      /** @type {Record<string, string>} */
      const ASK_ALL_BUSY_KEYS = {
        summary: 'job.label.summary',
        notes: 'job.label.notes',
        cards: 'job.label.cards',
        quiz: 'job.label.quiz',
        export: 'job.label.export',
        delete: 'job.label.delete',
        ingest: 'job.ingestBusy',
        learn: 'job.learnBusy',
        ask: 'ask.thinking',
        'ask-all': 'kb.ask.busy',
        reindex: 'progress.phase.reindex',
      };
      /**
       * @param {string | undefined} [action]
       */
      const busyLabelFor = (action) => t(ASK_ALL_BUSY_KEYS[action || ''] || 'progress.defaultPhase');

      /**
       * Mount-time re-attach: GET /jobs returns compact jobs (newest first). If one is still
       * running (page reloaded mid-job) adopt it into the shared busy / activeJobId / logs /
       * progress UI and keep polling through pollJob. A job the host marked interrupted after a
       * restart gets a one-time notice. Failures are silent: older hosts and test stubs may not
       * implement the list endpoint and that must never break the app.
       */
      /** Refresh the progress-tab task history. A non-array stub response is ignored (never wipes the list). */
      async function loadJobHistory() {
        if (!aliveRef.current) return;
        setJobHistoryBusy(true);
        setJobHistoryErr('');
        try {
          const listed = await apiGet('jobs?list=1');
          if (aliveRef.current && Array.isArray(listed)) setJobHistory(/** @type {VgJobInfo[]} */ (listed));
        } catch (e) {
          if (aliveRef.current) setJobHistoryErr(errorText(e));
        } finally {
          if (aliveRef.current) setJobHistoryBusy(false);
        }
      }

      /** Clear settled job records after an in-page confirmation; running jobs stay untouched. */
      async function clearJobHistory() {
        const settled = (Array.isArray(jobHistory) ? jobHistory : []).filter((j) => j && j.status !== 'running');
        if (!settled.length || jobHistoryBusy) return;
        const ok = await confirmDialog({
          title: t('jobs.clearConfirmTitle'),
          description: t('jobs.clearConfirmDesc', { n: settled.length }),
          confirmLabel: t('jobs.clearConfirm'),
          cancelLabel: t('common.cancel'),
          tone: 'danger',
        });
        if (!ok) return;
        setJobHistoryBusy(true);
        setJobHistoryMsg('');
        setJobHistoryErr('');
        try {
          const r = /** @type {VgClearJobsResult | null | undefined} */ (await apiPost('jobs/clear', {}));
          if (aliveRef.current) setJobHistoryMsg(t('jobs.cleared', { n: (r && r.removed) || 0 }));
          await loadJobHistory();
        } catch (e) {
          if (aliveRef.current) setJobHistoryErr(errorText(e));
        } finally {
          if (aliveRef.current) setJobHistoryBusy(false);
        }
      }

      async function resumeOrphanJobs() {
        try {
          const listed = await apiGet('jobs?list=1');
          if (!aliveRef.current || !Array.isArray(listed)) return;
          const jobs = /** @type {VgJobInfo[]} */ (listed);
          setJobHistory(jobs);
          if (busyRef.current || jobRef.current) return;
          // synthetic rows are tool-side active ops (not persisted jobs), never poll them here
          const running = jobs.find((j) => j && j.id && j.status === 'running' && !j.synthetic);
          const interrupted = jobs.find((j) => j && j.status === 'interrupted');
          if (interrupted && !running && !jobNoticeRef.current) {
            jobNoticeRef.current = true;
            setError(t('jobs.interrupted'));
          }
          if (!running) return;
          const token = { action: running.action || 'job', resumed: true };
          jobRef.current = token;
          busyRef.current = busyLabelFor(running.action);
          setBusy(busyRef.current);
          setActiveJobId(running.id);
          setLogs(Array.isArray(running.logs) ? running.logs : []);
          setJobProgress(running.progress && typeof running.progress === 'object' ? running.progress : null);
          try {
            const done = await videoActions.pollJob(running.id);
            if (done && running.action === 'ask-all' && done.result) {
              // The knowledge-base Q&A view owns the answer: hand the finished result over,
              // switch to the KB and let KbApp pick the seed up when it mounts.
              kbAskSeedRef.current = { question: (done.params && done.params.question) || '', result: /** @type {VgAskAllResult} */ (done.result) };
              if (aliveRef.current) setTab('kb');
            }
            await refreshLibrary();
          } catch (e) {
            if (/** @type {VgErrorLike} */ (e).code !== 'CANCELLED') setError(errorText(e));
          } finally {
            if (jobRef.current === token) {
              jobRef.current = null;
              busyRef.current = '';
              setActiveJobId('');
              setBusy('');
              setJobProgress(null);
            }
            loadJobHistory();
          }
        } catch (e) {}
      }

      /** Enter the in-app knowledge-base view, remembering which study view to return to. */
      function goKb() {
        if (tab !== 'kb' && tab !== 'settings' && tab !== 'progress' && !busyRef.current) kbReturnRef.current = tab;
        setTab('kb');
      }

      return {
        // state values
        status,
        library,
        current,
        tab,
        url,
        busy,
        activeJobId,
        logs,
        error,
        flashOpen,
        quizShow,
        question,
        askBusy,
        settings,
        settingsMsg,
        settingsTab,
        account,
        storage,
        ytCookieText,
        ytTestMsg,
        ytTestBusy,
        storageMsg,
        libFilter,
        libStatus,
        libTag,
        libCollection,
        libReview,
        kbSearchHits,
        kbSearchQ,
        kbSearchBusy,
        tagEdit,
        collectionEdit,
        reviewBusy,
        favBusy,
        packBusy,
        packMsg,
        partial,
        libQuery,
        qr,
        qrMsg,
        qrLeft,
        importDir,
        importOverwrite,
        importMerge,
        importBusy,
        jobProgress,
        dialog,
        home,
        seek,
        homeAll,
        ytLogin,
        ytLoginMsg,
        ytLoginBusy,
        jobHistory,
        jobHistoryBusy,
        jobHistoryMsg,
        jobHistoryErr,
        setYtLogin,
        setYtLoginMsg,
        setYtLoginBusy,
        // setters used by the shell and the extracted views
        setTab,
        setUrl,
        setError,
        setSettingsTab,
        setSettings,
        editSettings,
        setSettingsMsg,
        setStorageMsg,
        setYtCookieText,
        setFlashOpen,
        setQuizShow,
        setTagEdit,
        setCollectionEdit,
        setQuestion,
        setLibFilter,
        setLibStatus,
        setLibTag,
        setLibCollection,
        setLibReview,
        setLibQuery,
        setKbSearchHits,
        setPartial,
        setImportDir,
        setImportOverwrite,
        setImportMerge,
        setImportBusy,
        setSeek,
        setHomeAll,
        // refs
        ytFileRef,
        mediaRef,
        kbReturnRef,
        kbAskSeedRef,
        // in-page confirm dialog controller
        confirmDialog,
        closeDialog,
        // data loaders
        loadStatus,
        loadAccount,
        loadStorage,
        loadHome,
        // action closures (video-actions.js / settings-actions.js)
        ...videoActions,
        ...settingsActions,
        goKb,
        resumeOrphanJobs,
        loadJobHistory,
        clearJobHistory,
      };
    }
    /* ---------------- video, library and job actions ----------------
     * Pure factory: called on every StudyApp render with that render's values,
     * setters and refs. The returned closures behave exactly like the handlers
     * that used to be declared inside StudyApp.
     */
    /**
     * @param {VgVideoActionsContext} ctx
     */
    function createVideoActions(ctx) {
      const {
        url,
        current,
        activeJobId,
        packBusy,
        favBusy,
        askBusy,
        question,
        tab,
        libQuery,
        libFilter,
        libTag,
        libCollection,
        reviewBusy,
        prevTabRef,
        pollRef,
        aliveRef,
        currentRef,
        busyRef,
        jobRef,
        askRef,
        openSeqRef,
        searchSeqRef,
        tagSaveRef,
        refreshLibrary,
        loadHome,
        loadStatus,
        loadAccount,
        loadStorage,
        setTab,
        setError,
        setLogs,
        setBusy,
        setActiveJobId,
        setCurrent,
        setLibrary,
        setFlashOpen,
        setQuizShow,
        setTagEdit,
        setCollectionEdit,
        setReviewBusy,
        setPackMsg,
        setPackBusy,
        setPartial,
        setUrl,
        setAskBusy,
        setQuestion,
        setKbSearchBusy,
        setKbSearchHits,
        setKbSearchQ,
        setFavBusy,
        setLibQuery,
        setJobProgress,
        confirmDialog,
        loadJobHistory,
      } = ctx;

      const openSettings = () => {
        if (tab !== 'settings') prevTabRef.current = tab === 'kb' ? 'overview' : tab;
        setTab('settings');
        loadStatus();
        loadAccount();
        loadStorage();
      };
      async function runKbSearch() {
        const q = libQuery.trim();
        if (!q) {
          // Clearing the query also abandons an in-flight search.
          searchSeqRef.current++;
          setKbSearchBusy(false);
          setKbSearchHits(null);
          return;
        }
        // Only the newest search may write results: a slow earlier response must
        // not overwrite a newer query's hits.
        const seq = ++searchSeqRef.current;
        setKbSearchBusy(true);
        try {
          const hits = await apiGet(
            'search?q=' +
              encodeURIComponent(q) +
              '&limit=20' +
              (libFilter && libFilter !== 'all' ? '&platform=' + encodeURIComponent(libFilter) : '') +
              (libTag ? '&tag=' + encodeURIComponent(libTag) : '') +
              (libCollection ? '&collection=' + encodeURIComponent(libCollection) : '')
          );
          if (seq !== searchSeqRef.current) return;
          setKbSearchHits(/** @type {VgLibrarySearchHit[]} */ (hits));
          setKbSearchQ(q);
        } catch (e) {
          if (seq !== searchSeqRef.current) return;
          setError(t('error.search', { message: errorText(e) }));
        } finally {
          if (seq === searchSeqRef.current) setKbSearchBusy(false);
        }
      }
      function clearKbSearch() {
        // Abandon an in-flight search so its late response cannot repopulate hits.
        searchSeqRef.current++;
        setKbSearchBusy(false);
        setKbSearchHits(null);
        setKbSearchQ('');
        setLibQuery('');
      }
      // tagSaveRef is a synchronous in-flight lock shared by tags and collections:
      // Enter and the button (or a double Enter) in the same tick must not double-POST.
      /**
       * @param {string} id
       * @param {string} tags
       */
      async function saveTagsFor(id, tags) {
        if (tagSaveRef.current) return false;
        tagSaveRef.current = true;
        try {
          const r = /** @type {VgVideoTagsResponse} */ (await apiPost('video-tags', { id, tags }));
          setLibrary((ls) => ls.map((v) => (v.id === id ? { ...v, tags: r.tags } : v)));
          setCurrent((c) => (c && c.meta.id === id ? { ...c, meta: { ...c.meta, tags: r.tags } } : c));
          return true;
        } catch (e) {
          setError(t('error.saveTags', { message: errorText(e) }));
          return false;
        } finally {
          tagSaveRef.current = false;
        }
      }
      /**
       * @param {string} id
       * @param {string} collections
       */
      async function saveCollectionsFor(id, collections) {
        if (tagSaveRef.current) return false;
        tagSaveRef.current = true;
        try {
          const r = /** @type {VgVideoTagsResponse} */ (await apiPost('video-tags', { id, collections }));
          setLibrary((ls) => ls.map((v) => (v.id === id ? { ...v, collections: r.collections } : v)));
          setCurrent((c) => (c && c.meta.id === id ? { ...c, meta: { ...c.meta, collections: r.collections } } : c));
          return true;
        } catch (e) {
          setError(t('error.saveCollections', { message: errorText(e) }));
          return false;
        } finally {
          tagSaveRef.current = false;
        }
      }
      /**
       * @param {string} state
       * @param {string} [grade] SM-2 grade: again | hard | good
       */
      async function setReviewState(state, grade) {
        if (!current || reviewBusy) return;
        const targetId = current.meta.id;
        setReviewBusy(true);
        try {
          const body = grade ? { id: targetId, state, grade } : { id: targetId, state };
          const r = /** @type {VgReviewResponse} */ (await apiPost('video-review', body));
          const review = {
            state: r.state,
            count: r.count,
            lastReviewedAt: r.lastReviewedAt,
            ease: r.ease,
            intervalDays: r.intervalDays,
            reps: r.reps,
            dueAt: r.dueAt,
            lapses: r.lapses,
          };
          setCurrent((c) => (c && c.meta.id === targetId ? { ...c, meta: { ...c.meta, review } } : c));
          setLibrary((ls) =>
            ls.map((v) =>
              v.id === targetId
                ? {
                    ...v,
                    state: r.state,
                    reviewCount: r.count,
                    lastReviewedAt: r.lastReviewedAt,
                    ease: r.ease,
                    intervalDays: r.intervalDays,
                    reps: r.reps,
                    dueAt: r.dueAt,
                    lapses: r.lapses,
                  }
                : v
            )
          );
          setError('');
          setPackMsg(t('overview.reviewSaved', { state: t('overview.reviewState.' + r.state), n: r.count }));
          // Keep the knowledge home numbers (review count / queue) in sync with the new review record.
          if (typeof loadHome === 'function') loadHome();
        } catch (e) {
          setError(t('error.review', { message: errorText(e) }));
        } finally {
          setReviewBusy(false);
        }
      }
      async function toggleFavorite() {
        if (!current || favBusy) return;
        setFavBusy(true);
        const targetId = current.meta.id;
        try {
          const r = /** @type {VgVideoTagsResponse} */ (await apiPost('video-tags', { id: targetId, favorite: !current.meta.favorite }));
          setCurrent((c) => (c && c.meta.id === targetId ? { ...c, meta: { ...c.meta, favorite: r.favorite } } : c));
          await refreshLibrary();
        } catch (e) {
          setError(t('error.favorite', { message: errorText(e) }));
        } finally {
          setFavBusy(false);
        }
      }
      async function exportKnowledgePack() {
        if (packBusy) return;
        setPackBusy(true);
        setPackMsg('');
        try {
          const r = /** @type {VgKnowledgePackResult} */ (await apiPost('knowledge-pack', {}));
          setPackMsg(t('pack.generated', { dir: r.dir, count: r.manifest.count }));
        } catch (e) {
          setPackMsg(t('error.pack', { message: errorText(e) }));
        } finally {
          setPackBusy(false);
        }
      }
      const backFromSettings = () => {
        setTab(prevTabRef.current || 'overview');
      };

      /** Return to the knowledge home (no selected video) and refresh its stats. */
      function openHome() {
        openSeqRef.current++;
        currentRef.current = null;
        setCurrent(null);
        setError('');
        if (tab === 'settings' || tab === 'progress' || tab === 'kb') setTab('overview');
        if (typeof loadHome === 'function') loadHome();
      }

      /** Open a video from the home page and land on the requested study tab.
       * @param {string} id
       * @param {string} [toTab]
       */
      async function openFromHome(id, toTab) {
        const data = await openVideo(id);
        if (data && toTab) setTab(toTab);
        return data;
      }

      /**
       * @param {string} id
       * @returns {Promise<VgVideo | null>}
       */
      async function openVideo(id) {
        // Clicking v1 then v2 quickly must never let v1's slower response win.
        const seq = ++openSeqRef.current;
        try {
          const data = /** @type {VgVideo} */ (await apiGet('video?id=' + encodeURIComponent(id)));
          if (seq !== openSeqRef.current) return null;
          currentRef.current = data;
          setCurrent(data);
          setFlashOpen({});
          setQuizShow({});
          setError('');
          setTagEdit((data.meta.tags || []).join(', '));
          setCollectionEdit((data.meta.collections || []).join(', '));
          setPackMsg('');
          if (data.notes) setTab('summary');
          else if (data.summary) setTab('summary');
          else setTab('transcript');
          return data;
        } catch (e) {
          if (seq !== openSeqRef.current) return null;
          setError(t('error.readVideo', { message: errorText(e) }));
          return null;
        }
      }

      /**
       * @param {string} jobId
       * @returns {Promise<VgJobDetail>}
       */
      function pollJob(jobId) {
        const started = Date.now();
        return new Promise(
          /** @param {(job: VgJobDetail) => void} resolve @param {(reason: unknown) => void} reject */ (resolve, reject) => {
            const tick = async () => {
              if (!aliveRef.current) {
                reject(new Error(t('job.panelClosed')));
                return;
              }
              try {
                const job = /** @type {VgJobDetail} */ (await apiGet('job?id=' + jobId));
                if (!aliveRef.current) {
                  reject(new Error(t('job.panelClosed')));
                  return;
                }
                setLogs(job.logs || []);
                // Surface the host-reported progress while the job is running; a
                // terminal status clears it (the finally block also resets it).
                setJobProgress(job.status === 'running' ? job.progress || null : null);
                if (job.status === 'done') {
                  resolve(job);
                  return;
                }
                if (job.status === 'cancelled') {
                  const err = /** @type {VgError} */ (new Error(t('job.cancelled')));
                  err.code = 'CANCELLED';
                  reject(err);
                  return;
                }
                if (job.status === 'error' || job.status === 'interrupted') {
                  // An interrupted job (host restart) is terminal: treat it like an
                  // error instead of polling forever. Preserve the host error code so
                  // the UI can localize it.
                  const jerr = /** @type {VgError} */ (new Error((job.error && job.error.message) || t('job.failed')));
                  if (job.error && job.error.code) jerr.code = job.error.code;
                  reject(jerr);
                  return;
                }
                if (Date.now() - started > 2 * 3600 * 1000) {
                  reject(new Error(t('job.timeout')));
                  return;
                }
                pollRef.current = setTimeout(tick, 1200);
              } catch (e) {
                reject(e);
              }
            };
            tick();
          }
        );
      }

      /**
       * @param {string} action
       * @param {Record<string, unknown>} [params]
       * @param {string} [label]
       * @returns {Promise<VgJobDetail | null>}
       */
      async function runJob(action, params, label) {
        // Synchronous in-flight lock: state updates are async, so two clicks in
        // the same tick would both pass a `busy` check. The token identifies the
        // job that owns the shared busy/activeJobId UI.
        // busyRef reads the latest busy state even from a render closure captured
        // before another action started a job; jobRef covers the same-tick double
        // click where React state has not re-rendered yet.
        if (busyRef.current || jobRef.current) return null;
        /** @type {VgJobToken} */
        const token = { action };
        jobRef.current = token;
        busyRef.current = label || action;
        setBusy(label || action);
        setError('');
        setLogs([t('job.submitted')]);
        try {
          const job = /** @type {VgJobInfo} */ (await apiPost('jobs', { action, ...params }));
          // Only the owning job may adopt the id after the request resolves.
          if (jobRef.current !== token) return null;
          setActiveJobId(job.id);
          const done = await pollJob(job.id);
          await refreshLibrary();
          return done;
        } catch (e) {
          if (/** @type {VgErrorLike} */ (e).code !== 'CANCELLED') setError(errorText(e));
          await refreshLibrary();
          return null;
        } finally {
          // A losing/conflicting submit must never wipe the running job's UI.
          if (jobRef.current === token) {
            jobRef.current = null;
            busyRef.current = '';
            setActiveJobId('');
            setBusy('');
            setJobProgress(null);
          }
          // A finished job becomes a history row; refresh without blocking the caller.
          if (typeof loadJobHistory === 'function') loadJobHistory();
        }
      }

      async function cancelJob() {
        if (!activeJobId) return;
        try {
          await apiPost('jobs/cancel', { id: activeJobId });
        } catch (e) {
          setError(errorText(e));
        }
      }

      /**
       * @param {boolean} ingestOnly
       */
      async function doLearn(ingestOnly) {
        const link = url.trim();
        if (!link) {
          setError(t('error.emptyUrl'));
          return;
        }
        if (busyRef.current || jobRef.current) return;
        setTab('progress');
        const done = await runJob(ingestOnly ? 'ingest' : 'learn', { url: link }, ingestOnly ? t('job.ingestBusy') : t('job.learnBusy'));
        if (done && done.result) {
          const result = /** @type {VgLearnResult} */ (done.result);
          const id = /** @type {string} */ (result.id);
          /** @type {Array<[string, string]>} */
          const failDefs = [
            ['summaryError', t('fail.summary')],
            ['notesError', t('fail.notes')],
            ['cardsError', t('fail.cards')],
            ['quizError', t('fail.quiz')],
          ];
          const fails = failDefs.filter(([k]) => result[k]);
          if (fails.length) setPartial({ id, fails: fails.map(([k, l]) => ({ key: k, label: l, message: String(result[k]).slice(0, 200) })) });
          else setPartial(null);
          const data = await openVideo(id);
          if (data && currentRef.current?.meta?.id === id) {
            setTab(ingestOnly ? 'transcript' : result.notes ? 'summary' : result.summary ? 'summary' : 'overview');
            setUrl('');
          } else if (!currentRef.current) {
            setTab('overview');
          }
        } else if (!jobRef.current) {
          // A failed/cancelled learn leaves nothing to watch on the progress tab. Fall
          // back to the overview whether or not a video is loaded: with a video already
          // open the progress tab is hidden (busy is cleared), so leaving tab='progress'
          // would strand the user on an invisible tab that is the only aria-selected one.
          setTab('overview');
        }
      }

      /**
       * @param {string} action
       */
      async function doTabAction(action) {
        // Read the live video id from the ref, not the render closure: by the
        // time the job settles the user may have switched to another video.
        const cur = currentRef.current;
        if (!cur) return;
        // A job is already running: do not submit a conflicting one and do not
        // disturb the shared progress UI.
        if (busyRef.current || jobRef.current) return;
        const id = cur.meta.id;
        /** @type {Record<string, string>} */
        const jobLabels = { summary: t('job.label.summary'), notes: t('job.label.notes'), cards: t('job.label.cards'), quiz: t('job.label.quiz') };
        const label = jobLabels[action] || action;
        setTab('progress');
        const done = await runJob(action, { id }, label);
        if (!done) {
          // Only return to this video's overview when no other job took over and
          // the user has not switched videos in between; a lock rejection must
          // leave the running job's progress view visible.
          if (!jobRef.current && currentRef.current?.meta?.id === id) setTab('overview');
          return;
        }
        if (currentRef.current?.meta?.id === id) {
          const data = await openVideo(id);
          if (data && currentRef.current?.meta?.id === id) setTab(action);
        }
      }

      async function doExport(format = 'md') {
        if (!current) return;
        const done = await runJob('export', { id: current.meta.id, ...(format === 'srt' ? { format } : {}) }, t(format === 'srt' ? 'job.label.exportSrt' : 'job.label.export'));
        if (done && done.result) {
          setError('');
          setPackMsg(t('pack.exported', { path: done.result.path }));
        }
      }
      const doExportSrt = () => doExport('srt');

      async function doDelete() {
        if (!current) return;
        const ok = await confirmDialog({
          title: t('confirm.delete.title'),
          description: t('confirm.delete.body', { title: current.meta.title || current.meta.id }),
          confirmLabel: t('common.delete'),
          cancelLabel: t('common.cancel'),
          tone: 'danger',
        });
        if (!ok) return;
        const done = await runJob('delete', { id: current.meta.id }, t('job.label.delete'));
        if (done) {
          currentRef.current = null;
          setCurrent(null);
          await refreshLibrary();
        }
      }

      async function ask() {
        // askRef is the synchronous twin of askBusy: two Enter presses in the same
        // tick see the same stale askBusy=false, so only the ref can stop the 2nd.
        if (!current || !question.trim() || askBusy || askRef.current) return;
        const targetId = current.meta.id;
        const q = question.trim();
        askRef.current = true;
        setQuestion('');
        setAskBusy(true);
        setError('');
        try {
          const job = /** @type {VgJobInfo} */ (await apiPost('jobs', { action: 'ask', id: targetId, question: q }));
          const done = await pollJob(job.id);
          const result = /** @type {VgAskResult} */ (done.result);
          setCurrent((c) =>
            c && c.meta.id === targetId ? { ...c, chat: [...(c.chat || []), { q, a: result.text, citations: result.citations || [], at: new Date().toISOString() }] } : c
          );
        } catch (e) {
          setError(t('error.ask', { message: errorText(e) }));
          setQuestion(q);
        } finally {
          askRef.current = false;
          setAskBusy(false);
          setLogs([]);
        }
        // Do not yank the user to the ask tab if they switched videos meanwhile.
        if (currentRef.current?.meta?.id === targetId) setTab('ask');
      }

      return {
        openSettings,
        backFromSettings,
        openHome,
        openFromHome,
        runKbSearch,
        clearKbSearch,
        saveTagsFor,
        saveCollectionsFor,
        setReviewState,
        toggleFavorite,
        exportKnowledgePack,
        openVideo,
        pollJob,
        runJob,
        cancelJob,
        doLearn,
        doTabAction,
        doExport,
        doExportSrt,
        doDelete,
        ask,
      };
    }

    /* ---------------- settings, QR login and storage actions ---------------- */
    /**
     * @param {VgSettingsActionsContext} ctx
     */
    function createSettingsActions(ctx) {
      const {
        settings,
        ytCookieText,
        qrTimer,
        qrTick,
        settingsDirtyRef,
        settingsRef,
        qrSessionRef,
        importRef,
        ytLoginTimerRef,
        ytLoginSessionRef,
        loadStatus,
        loadAccount,
        loadStorage,
        refreshLibrary,
        setQr,
        setQrLeft,
        setQrMsg,
        setYtTestBusy,
        setYtTestMsg,
        setSettings,
        setYtLogin,
        setYtLoginMsg,
        setYtLoginBusy,
        ytLoginBusy,
        setSettingsMsg,
        setYtCookieText,
        setStorageMsg,
        importDir,
        importOverwrite,
        importMerge,
        importBusy,
        setImportBusy,
        confirmDialog,
      } = ctx;

      // Each openBiliQr gets a session token. A stale response (QR generation or a
      // poll) from a closed/regenerated session must never write QR state or
      // (re)start timers for the newer session.
      async function openBiliQr() {
        const session = ++qrSessionRef.current;
        setQrMsg(t('qr.generating'));
        setQr(null);
        setQrLeft(0);
        if (qrTimer.current) {
          clearInterval(qrTimer.current);
          qrTimer.current = null;
        }
        if (qrTick.current) {
          clearInterval(qrTick.current);
          qrTick.current = null;
        }
        try {
          const r = /** @type {VgQrResponse | null | undefined} */ (await apiPost('bili-qr', {}));
          if (session !== qrSessionRef.current) return;
          if (!r || !r.key) {
            setQrMsg(t('error.qrGenerate', { message: (r && r.error) || t('qr.noCode') }));
            return;
          }
          setQr(r);
          setQrLeft(180);
          setQrMsg(t('qr.scanHint'));
          qrTick.current = setInterval(() => {
            if (session !== qrSessionRef.current) return;
            setQrLeft(/** @param {number} n */ (n) => (n > 0 ? n - 1 : 0));
          }, 1000);
          if (qrTimer.current) clearInterval(qrTimer.current);
          qrTimer.current = setInterval(async () => {
            if (session !== qrSessionRef.current) return;
            try {
              const p = /** @type {VgQrPollResult | null | undefined} */ (await apiPost('bili-qr-poll', { key: r.key }));
              if (session !== qrSessionRef.current) return;
              if (!p || p.ok === false) {
                setQrMsg(t('error.qrPoll', { message: (p && p.error) || t('error.unknown') }));
                return;
              }
              if (p.state === 'waiting') {
                /* keep */
              } else if (p.state === 'scanned') {
                setQrMsg(t('qr.scanned'));
              } else if (p.state === 'expired') {
                setQrMsg(t('qr.expired'));
                // Terminal: invalidate in-flight duplicate polls for this session.
                qrSessionRef.current++;
                clearInterval(/** @type {number} */ (qrTimer.current));
                qrTimer.current = null;
                if (qrTick.current) {
                  clearInterval(qrTick.current);
                  qrTick.current = null;
                }
                setQrLeft(0);
              } else if (p.state === 'ok') {
                qrSessionRef.current++;
                clearInterval(/** @type {number} */ (qrTimer.current));
                qrTimer.current = null;
                setQrMsg(p.userId ? t('qr.loginSuccessUid', { uid: p.userId }) : t('qr.loginSuccess'));
                setQr(null);
                setQrLeft(0);
                if (qrTick.current) {
                  clearInterval(qrTick.current);
                  qrTick.current = null;
                }
                loadStatus();
                loadAccount();
              } else {
                setQrMsg(t('qr.status', { state: p.message || p.state }));
              }
            } catch (e) {
              if (session !== qrSessionRef.current) return;
              setQrMsg(t('error.qrPollError', { message: errorText(e) }));
            }
          }, 2000);
        } catch (e) {
          if (session !== qrSessionRef.current) return;
          setQrMsg(t('error.qrGenerate', { message: errorText(e) }));
        }
      }
      function closeBiliQr() {
        // Invalidate the session first so late responses while a request is in flight are ignored.
        qrSessionRef.current++;
        if (qrTimer.current) {
          clearInterval(qrTimer.current);
          qrTimer.current = null;
        }
        if (qrTick.current) {
          clearInterval(qrTick.current);
          qrTick.current = null;
        }
        setQr(null);
        setQrMsg('');
        setQrLeft(0);
      }

      async function testYoutube() {
        setYtTestMsg(t('yt.connTesting'));
        setYtTestBusy(true);
        try {
          const browser = settings.youtubeBrowser || '';
          const r = /** @type {VgYtTestResult} */ (await apiPost('yt-test', { proxy: settings.youtubeProxy || '', browser }));
          if (r.ok) {
            const title = (r.title || '').slice(0, 60);
            setYtTestMsg(r.browser ? t('yt.testOkBrowser', { browser: r.browser, ms: r.ms, title }) : t('yt.testOk', { ms: r.ms, title }));
          } else {
            const errorKey = r.code ? /** @type {Record<string, string | undefined>} */ (HOST_ERROR_KEYS)[r.code] : '';
            const local = errorKey ? t(errorKey) : '';
            setYtTestMsg(t('yt.testFail', { message: local || r.message || t('error.unknownError') }));
          }
        } catch (e) {
          setYtTestMsg(t('error.ytTest', { message: errorText(e) }));
        } finally {
          setYtTestBusy(false);
        }
      }

      async function ownBiliSave() {
        setSettingsMsg('');
        setQrMsg('');
        try {
          if (settings.cookie) {
            const r = /** @type {VgBiliSaveResult} */ (await apiPost('bili-sessdata', { cookie: settings.cookie }));
            setSettings((p) => ({ ...p, cookie: '' }));
            setSettingsMsg(r.verified ? (r.uname ? t('bili.sessdataValidName', { name: r.uname }) : t('bili.sessdataValid')) : t('bili.sessdataSaved'));
          } else {
            setSettingsMsg(t('bili.noSessdata'));
          }
          loadStatus();
          loadAccount();
        } catch (e) {
          setSettingsMsg(t('error.save', { message: errorText(e) }));
        }
      }
      // A successfully saved field is no longer a draft unless the user kept editing
      // it while the request was in flight (compare with the saved snapshot).
      /**
       * @param {Record<string, unknown>} saved
       */
      function clearDirtyIfSaved(saved) {
        const cur = settingsRef.current || {};
        const dirty = settingsDirtyRef.current;
        const current = /** @type {Record<string, unknown>} */ (cur);
        for (const k of Object.keys(saved)) if (current[k] === saved[k]) delete dirty[k];
      }
      async function ownYoutubeSave() {
        setSettingsMsg('');
        const saved = {
          youtubeProxy: settings.youtubeProxy,
          youtubeMaxHeight: settings.youtubeMaxHeight,
          youtubeBrowser: settings.youtubeBrowser || '',
          genericProxy: settings.genericProxy || '',
          genericMaxHeight: settings.genericMaxHeight || 720,
          perSite: settings.perSite || {},
        };
        try {
          await apiPost('settings', saved);
          clearDirtyIfSaved(saved);
          setSettingsMsg(t('settings.youtubeSaved'));
          loadStatus();
          loadAccount();
        } catch (e) {
          setSettingsMsg(t('error.save', { message: errorText(e) }));
        }
      }
      async function ownTranscribeSave() {
        setSettingsMsg('');
        const saved = { asrModel: settings.asrModel, language: settings.language, keepMedia: settings.keepMedia };
        try {
          await apiPost('settings', saved);
          clearDirtyIfSaved(saved);
          setSettingsMsg(t('settings.transcribeSaved'));
          loadStatus();
        } catch (e) {
          setSettingsMsg(t('error.save', { message: errorText(e) }));
        }
      }
      async function biliLogout() {
        const ok = await confirmDialog({
          title: t('confirm.logout.title'),
          description: t('confirm.logout.body'),
          confirmLabel: t('confirm.logout.confirm'),
          cancelLabel: t('common.cancel'),
          tone: 'danger',
        });
        if (!ok) return;
        try {
          await apiPost('bili-logout', {});
          setQr(null);
          setQrMsg(t('qr.loggedOut'));
          setSettings((p) => ({ ...p, cookie: '', hasCookie: false }));
          loadStatus();
          loadAccount();
        } catch (e) {
          setSettingsMsg(t('error.logout', { message: errorText(e) }));
        }
      }
      /**
       * @param {string} content
       * @param {VgCookieSource} [sourceLabel]
       */
      async function importYtCookies(content, sourceLabel) {
        if (!content || content.length < 20) {
          setSettingsMsg(t('cookies.tooShort'));
          return;
        }
        try {
          await apiPost('youtube-cookies', { content });
          setSettingsMsg(
            sourceLabel && sourceLabel.kind === 'file'
              ? t('cookies.importedFile', { name: sourceLabel.name, size: fmtBytes(content.length) })
              : t('cookies.importedSaved', { size: fmtBytes(content.length) })
          );
          setYtCookieText('');
          loadStatus();
          loadAccount();
          loadStorage();
        } catch (e) {
          setSettingsMsg(t('error.import', { message: errorText(e) }));
        }
      }
      async function saveYtCookieText() {
        await importYtCookies(ytCookieText, { kind: 'saved' });
      }
      /**
       * @param {VgFileEvent} e
       */
      async function onPickYtCookieFile(e) {
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        try {
          const text = await f.text();
          await importYtCookies(text, { kind: 'file', name: f.name });
        } catch (err) {
          setSettingsMsg(t('error.readFile', { message: /** @type {VgErrorLike} */ (err).message || err }));
        }
        try {
          e.target.value = '';
        } catch (err) {}
      }
      async function clearYtCookies() {
        const ok = await confirmDialog({
          title: t('confirm.clearYt.title'),
          description: t('confirm.clearYt.body'),
          confirmLabel: t('confirm.clearYt.confirm'),
          cancelLabel: t('common.cancel'),
          tone: 'danger',
        });
        if (!ok) return;
        try {
          const r = /** @type {VgYtCookieResult} */ (await apiPost('youtube-cookies', { clear: true }));
          setSettingsMsg(r.deleted ? t('cookies.cleared') : t('cookies.notFound'));
          setSettings((p) => ({ ...p, hasYoutubeCookies: false }));
          loadStatus();
          loadAccount();
          loadStorage();
        } catch (e) {
          setSettingsMsg(t('error.clear', { message: errorText(e) }));
        }
      }
      async function cleanStorage() {
        const ok = await confirmDialog({
          title: t('confirm.cleanStorage.title'),
          description: t('confirm.cleanStorage.body'),
          confirmLabel: t('confirm.cleanStorage.confirm'),
          cancelLabel: t('common.cancel'),
          tone: 'danger',
        });
        if (!ok) return;
        try {
          const r = /** @type {VgStorageCleanResult} */ (await apiPost('storage/clean', {}));
          setStorageMsg(t('storage.cleaned', { count: r.removed, size: fmtBytes(r.freed) }));
          loadStorage();
        } catch (e) {
          setStorageMsg(t('error.clean', { message: errorText(e) }));
        }
      }
      async function importKnowledgePack() {
        const dir = String(importDir || '').trim();
        if (!dir) {
          setStorageMsg(t('st.importPackNeedDir'));
          return;
        }

        // importRef is the synchronous twin of importBusy (same-tick clicks see stale importBusy=false).
        if (importBusy || importRef.current) return;
        importRef.current = true;
        setImportBusy(true);
        setStorageMsg('');
        try {
          const mode = importMerge ? 'merge' : importOverwrite ? 'replace' : 'skip';
          const r = /** @type {VgImportResult} */ (await apiPost('knowledge-pack-import', { dir, overwrite: Boolean(importOverwrite), mode }));
          let msg = t('st.importPackDone', { imported: (r.imported || []).length, skipped: (r.skipped || []).length, errors: (r.errors || []).length });
          if (r.errors && r.errors.length) {
            msg += ' ' + t('st.importPackErrors', { detail: r.errors.map(/** @param {VgImportError} x */ (x) => (x.id || '?') + ': ' + x.message).join('; ') });
          }
          setStorageMsg(msg);
          if (typeof refreshLibrary === 'function') await refreshLibrary();
          await loadStorage();
        } catch (e) {
          setStorageMsg(t('error.importPack', { message: errorText(e) }));
        } finally {
          importRef.current = false;
          setImportBusy(false);
        }
      }
      /**
       * @param {string} which
       */
      async function openFolder(which) {
        try {
          const r = /** @type {VgOpenFolderResult} */ (await apiPost('open-folder', { which }));
          setStorageMsg(t('storage.opened', { path: r.opened }));
        } catch (e) {
          setStorageMsg(t('error.open', { message: errorText(e) }));
        }
      }
      /**
       * @param {string | null | undefined} p
       */
      async function copyPath(p) {
        try {
          await navigator.clipboard.writeText(p || '');
          setStorageMsg(t('storage.copied'));
        } catch (e) {
          setStorageMsg(t('error.copy', { message: errorText(e) }));
        }
      }

      /* ---------------- YouTube: sign in with a throwaway Chrome profile ----------------
       * The host opens a separate Chrome window (temp profile) and polls the CDP cookie jar;
       * once Google auth cookies exist it writes a cookies.txt into the DSH credential store.
       * We only talk to our own /yt-login endpoints; no cookie value ever reaches the client.
       */
      function stopYtLoginTimer() {
        if (ytLoginTimerRef.current) {
          clearInterval(ytLoginTimerRef.current);
          ytLoginTimerRef.current = null;
        }
      }
      /** Start a new logical login session; an in-flight poll/finish from an older token becomes stale. */
      function bumpYtLoginSession() {
        ytLoginSessionRef.current = (ytLoginSessionRef.current || 0) + 1;
        return ytLoginSessionRef.current;
      }
      /**
       * @param {number} [session]
       */
      async function finishChromeLogin(session) {
        const mine = session === undefined ? ytLoginSessionRef.current : session;
        stopYtLoginTimer();
        setYtLoginBusy(true);
        setYtLoginMsg(t('yt.chromeLoginSaving'));
        try {
          const r = /** @type {VgYtLoginFinish} */ (await apiPost('yt-login/finish', {}));
          if (ytLoginSessionRef.current !== mine) return; // cancelled/reopened while the request was in flight
          if (r && r.configured) {
            setYtLogin(null);
            setYtLoginMsg(t('yt.chromeLoginDone', { n: r.ytCookieCount || r.cookieCount || 0 }));
            loadStatus();
            loadAccount();
            loadStorage();
          } else {
            setYtLoginMsg(t('yt.chromeLoginFail', { message: t('error.unknownError') }));
          }
        } catch (e) {
          if (ytLoginSessionRef.current !== mine) return;
          const err = /** @type {VgErrorLike | null | undefined} */ (e);
          const code = err && err.code;
          if (code === 'YT_LOGIN_NOT_READY') setYtLoginMsg(t('yt.chromeLoginWaiting'));
          else if (code === 'YT_LOGIN_CLOSED') setYtLoginMsg(t('yt.chromeLoginClosed'));
          else setYtLoginMsg(t('yt.chromeLoginFail', { message: errorText(e) }));
        } finally {
          if (ytLoginSessionRef.current === mine) setYtLoginBusy(false);
        }
      }
      async function pollChromeLogin() {
        const mine = ytLoginSessionRef.current;
        try {
          const r = /** @type {VgYtLoginState | null} */ (await apiGet('yt-login'));
          if (ytLoginSessionRef.current !== mine) return; // stale response from a cancelled/reopened session
          setYtLogin(r || null);
          if (!r || !r.active) {
            stopYtLoginTimer();
            if (r && r.phase === 'expired') setYtLoginMsg(t('yt.chromeLoginExpired'));
            else if (r && (r.phase === 'closed' || r.phase === 'error') && !ytLoginBusy) setYtLoginMsg(t('yt.chromeLoginClosed'));
            return;
          }
          if (r.loggedIn) {
            stopYtLoginTimer();
            await finishChromeLogin(mine);
          } else {
            setYtLoginMsg(t('yt.chromeLoginWaiting'));
          }
        } catch (e) {
          // Transient poll errors are fine; the next tick retries.
        }
      }
      async function startChromeLogin() {
        if (ytLoginBusy) return;
        stopYtLoginTimer();
        const mine = bumpYtLoginSession();
        setYtLoginBusy(true);
        setYtLoginMsg(t('yt.chromeLoginOpening'));
        try {
          const r = /** @type {VgYtLoginState | null} */ (await apiPost('yt-login', {}));
          if (ytLoginSessionRef.current !== mine) return; // cancelled while the window was being opened
          setYtLogin(r || null);
          if (r && r.phase === 'no-browser') {
            setYtLoginMsg(t('yt.chromeLoginNoBrowser'));
            return;
          }
          if (!r || !r.active) {
            setYtLoginMsg(t('yt.chromeLoginFail', { message: (r && r.error) || t('error.unknownError') }));
            return;
          }
          setYtLoginMsg(t('yt.chromeLoginWaiting'));
          ytLoginTimerRef.current = setInterval(pollChromeLogin, 1800);
          // Probe once right away so an already-signed-in temp window (rare) is handled.
          pollChromeLogin();
        } catch (e) {
          if (ytLoginSessionRef.current !== mine) return;
          setYtLoginMsg(t('yt.chromeLoginFail', { message: errorText(e) }));
        } finally {
          if (ytLoginSessionRef.current === mine) setYtLoginBusy(false);
        }
      }
      async function cancelChromeLogin() {
        bumpYtLoginSession();
        stopYtLoginTimer();
        setYtLoginBusy(false);
        setYtLogin(null);
        try {
          await apiPost('yt-login/cancel', {});
        } catch (e) {}
        setYtLoginMsg(t('yt.chromeLoginCanceled'));
      }

      return {
        openBiliQr,
        closeBiliQr,
        testYoutube,
        ownBiliSave,
        ownYoutubeSave,
        ownTranscribeSave,
        biliLogout,
        importYtCookies,
        saveYtCookieText,
        onPickYtCookieFile,
        clearYtCookies,
        cleanStorage,
        openFolder,
        copyPath,
        importKnowledgePack,
        startChromeLogin,
        cancelChromeLogin,
        finishChromeLogin,
      };
    }

    /* ---------------- in-page confirmation dialog + shared dialog focus helpers ---------------- */
    const DIALOG_FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

    /**
     * @param {unknown} container
     * @returns {VgFocusable[]}
     */
    function dialogFocusables(container) {
      if (!container || typeof container !== 'object') return [];
      const q = /** @type {{ querySelectorAll?: (selector: string) => ArrayLike<unknown> }} */ (container).querySelectorAll;
      if (typeof q !== 'function') return [];
      try {
        return /** @type {VgFocusable[]} */ (Array.prototype.slice.call(q.call(container, DIALOG_FOCUSABLE)));
      } catch (e) {
        return [];
      }
    }

    /**
     * @param {{ preventDefault?: (() => void) | undefined } | null | undefined} ev
     */
    function dialogPrevent(ev) {
      if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
    }

    /** Keep Tab / Shift+Tab inside a dialog; returns true when the key was handled.
     * @param {unknown} container
     * @param {VgKeyEvent | null | undefined} ev
     */
    function trapDialogTab(container, ev) {
      if (!ev || ev.key !== 'Tab') return false;
      const items = dialogFocusables(container);
      if (!items.length) {
        dialogPrevent(ev);
        return true;
      }
      /** @type {VgFocusable | null} */
      const active = typeof document !== 'undefined' ? document.activeElement : null;
      const first = items[0];
      const last = items[items.length - 1];
      const inside = active !== null && items.indexOf(active) >= 0;
      if (ev.shiftKey) {
        if (active === first || !inside) {
          dialogPrevent(ev);
          if (last && typeof last.focus === 'function') last.focus();
        }
      } else if (active === last || !inside) {
        dialogPrevent(ev);
        if (first && typeof first.focus === 'function') first.focus();
      }
      return true;
    }

    /**
     * In-page replacement for window.confirm. Rendered by StudyApp at the root of
     * the tree; dialog is the state object created by confirmDialog() in state.js:
     * { title, description, confirmLabel, cancelLabel, tone, resolve }.
     * Focus starts on the safe (cancel) button for danger prompts, Tab loops
     * inside the dialog, Esc / backdrop click cancels, and focus returns to the
     * element that opened the dialog once it closes.

      * @param {VgConfirmDialogProps} props
      */
    function ConfirmDialog(props) {
      const { dialog, onClose } = props;
      const boxRef = useRef(/** @type {HTMLElement | null} */ (null));
      const cancelRef = useRef(/** @type {HTMLButtonElement | null} */ (null));
      const confirmRef = useRef(/** @type {HTMLButtonElement | null} */ (null));
      const openRef = useRef(false);
      const returnFocusRef = useRef(/** @type {VgFocusable | null} */ (null));

      useEffect(() => {
        if (dialog) {
          if (!openRef.current) {
            openRef.current = true;
            try {
              returnFocusRef.current = typeof document !== 'undefined' ? document.activeElement : null;
            } catch (e) {
              returnFocusRef.current = null;
            }
            const target = dialog.tone === 'danger' ? cancelRef.current : confirmRef.current || cancelRef.current;
            if (target && typeof target.focus === 'function') {
              try {
                target.focus();
              } catch (e) {}
            }
          }
        } else if (openRef.current) {
          openRef.current = false;
          const prev = returnFocusRef.current;
          returnFocusRef.current = null;
          if (prev && typeof prev.focus === 'function' && prev.isConnected !== false) {
            try {
              prev.focus();
            } catch (e) {}
          }
        }
      });

      if (!dialog) return null;
      const danger = dialog.tone === 'danger';
      const titleId = 'vg-confirm-title';
      const descId = 'vg-confirm-desc';
      /**
       * @param {boolean} ok
       */
      const close = (ok) => {
        if (typeof onClose === 'function') onClose(ok);
      };
      return h(
        'div',
        {
          className: 'vg-dialog-backdrop',
          onClick: /** @param {VgMouseEvent} [ev] */ (ev) => {
            if (ev && ev.target === ev.currentTarget) close(false);
          },
        },
        h(
          'div',
          {
            className: 'vg-dialog',
            role: 'dialog',
            'aria-modal': 'true',
            'aria-labelledby': titleId,
            'aria-describedby': dialog.description ? descId : undefined,
            tabIndex: -1,
            ref: boxRef,
            onKeyDown: /** @param {VgKeyEvent} [ev] */ (ev) => {
              if (!ev) return;
              if (ev.key === 'Escape') {
                dialogPrevent(ev);
                if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
                close(false);
                return;
              }
              trapDialogTab(ev.currentTarget ? ev.currentTarget : boxRef.current, ev);
            },
          },
          h('h2', { className: 'vg-dialog-title', id: titleId }, dialog.title || t('dialog.defaultTitle')),
          dialog.description ? h('p', { className: 'vg-dialog-desc', id: descId }, dialog.description) : null,
          h(
            'div',
            { className: 'vg-dialog-actions' },
            h('button', { type: 'button', ref: cancelRef, className: 'vg-btn', onClick: () => close(false) }, dialog.cancelLabel || t('dialog.defaultCancel')),
            h(
              'button',
              { type: 'button', ref: confirmRef, className: 'vg-btn ' + (danger ? 'vg-btn-danger' : 'vg-btn-primary'), onClick: () => close(true) },
              dialog.confirmLabel || t('dialog.defaultConfirm')
            )
          )
        )
      );
    }

    /* ---------------- study views (all data arrives via one props object) ---------------- */

    // Timestamp chips are keyboard-operable: role=button + Enter/Space with the
    // activation keys stopped so they cannot reach an enclosing control.
    /**
     * @param {() => void} onActivate
     */
    function tsA11y(onActivate) {
      return {
        role: 'button',
        tabIndex: 0,
        onKeyDown: /** @param {VgKeyEvent} e */ (e) => {
          if (isActivationKey(e)) {
            e.preventDefault();
            e.stopPropagation();
            onActivate();
          }
        },
        onClick: onActivate,
      };
    }
    /**
     * @param {VgOverviewProps} props
     */
    function viewOverview(props) {
      const {
        meta,
        busy,
        doDelete,
        doExport,
        doExportSrt,
        doTabAction,
        favBusy,
        reviewBusy,
        saveTagsFor,
        setTagEdit,
        tagEdit,
        toggleFavorite,
        saveCollectionsFor,
        setCollectionEdit,
        collectionEdit,
        setReviewState,
      } = props;
      if (!meta) return h('div', { className: 'vg-empty' }, t('overview.pick'));
      const metaSafe = /** @type {VgMeta} */ (meta);
      return h(
        'div',
        null,
        h(
          'div',
          { className: 'vg-hero' },
          meta.cover ? h('img', { className: 'vg-cover', src: API + '/cover?id=' + encodeURIComponent(meta.id), alt: t('overview.coverAlt'), loading: 'lazy' }) : null,
          h(
            'div',
            { style: { minWidth: 0 } },
            h('h1', { className: 'vg-h1' }, meta.title),
            h(
              'div',
              { className: 'vg-meta' },
              h('span', null, t('overview.up', { name: meta.author || t('overview.unknown') })),
              h('span', null, t('overview.duration', { time: clock(meta.duration) })),
              (meta.pages || 0) > 1 ? h('span', null, t('overview.pages', { page: meta.page, pages: meta.pages })) : null,
              h('span', null, t('overview.transcript', { source: meta.transcriptSource || t('overview.notTranscribed'), chars: meta.transcriptChars || 0 }))
            ),
            h(
              'div',
              { className: 'vg-chips' },
              meta.summary ? h('span', { className: 'vg-chip' }, t('overview.chipSummary')) : null,
              meta.notes ? h('span', { className: 'vg-chip' }, t('overview.chipNotes')) : null,
              meta.cardCount ? h('span', { className: 'vg-chip' }, t('overview.chipCards', { n: meta.cardCount })) : null
            ),
            h(
              'div',
              { className: 'vg-row', style: { marginTop: 8 } },
              isHttpUrl(meta.url)
                ? h('a', { className: 'vg-btn vg-btn-sm', href: meta.url, target: '_blank', rel: 'noreferrer', style: { textDecoration: 'none' } }, t('overview.openSource'))
                : null,
              h('button', { className: 'vg-btn vg-btn-sm', onClick: doExport, disabled: Boolean(busy) }, t('overview.exportMarkdown')),
              h('button', { className: 'vg-btn vg-btn-sm', onClick: doExportSrt, disabled: Boolean(busy) }, t('overview.exportSrt')),
              h(
                'button',
                { className: 'vg-btn vg-btn-sm', onClick: toggleFavorite, disabled: favBusy, 'aria-pressed': Boolean(meta.favorite) },
                meta.favorite ? t('overview.favorited') : t('overview.favorite')
              ),
              h('button', { className: 'vg-btn vg-btn-sm', onClick: () => doTabAction('summary'), disabled: Boolean(busy) }, t('overview.redoSummary')),
              h('button', { type: 'button', className: 'vg-btn vg-btn-sm vg-btn-delete', onClick: doDelete, disabled: Boolean(busy) }, t('common.delete'))
            ),
            h(
              'div',
              { className: 'vg-row', style: { marginTop: 8 } },
              h('span', { className: 'vg-muted' }, t('overview.tagsLabel')),
              (metaSafe.tags || []).map(/** @param {string} tag */ (tag) => h('span', { key: tag, className: 'vg-tag on' }, '#' + tag)),
              h('input', {
                className: 'vg-input',
                style: { maxWidth: 240, padding: '4px 8px', fontSize: 11 },
                placeholder: t('overview.tagsPlaceholder'),
                value: tagEdit,
                'aria-label': t('overview.tagsAria'),
                onChange: /** @param {VgValueEvent} e */ (e) => setTagEdit(e.target.value),
                onKeyDown: /** @param {VgKeyEvent} e */ async (e) => {
                  if (e.key === 'Enter' && !isImeComposing(e)) {
                    if (await saveTagsFor(meta.id, tagEdit)) setTagEdit('');
                  }
                },
              }),
              h(
                'button',
                {
                  type: 'button',
                  className: 'vg-btn vg-btn-sm',
                  onClick: async () => {
                    if (await saveTagsFor(meta.id, tagEdit)) setTagEdit('');
                  },
                },
                t('overview.saveTags')
              )
            ),
            h(
              'div',
              { className: 'vg-row', style: { marginTop: 8 } },
              h('span', { className: 'vg-muted' }, t('overview.collectionsLabel')),
              (meta.collections || []).length
                ? (metaSafe.collections || []).map(/** @param {string} c */ (c) => h('span', { key: c, className: 'vg-chip' }, '📁 ' + c))
                : h('span', { className: 'vg-muted' }, t('overview.noCollections')),
              h('input', {
                className: 'vg-input',
                style: { maxWidth: 260, padding: '4px 8px', fontSize: 11 },
                placeholder: t('overview.collectionsPlaceholder'),
                value: collectionEdit,
                'aria-label': t('overview.collectionsAria'),
                onChange: /** @param {VgValueEvent} e */ (e) => setCollectionEdit(e.target.value),
                onKeyDown: /** @param {VgKeyEvent} e */ async (e) => {
                  if (e.key === 'Enter' && !isImeComposing(e)) {
                    if (await saveCollectionsFor(meta.id, collectionEdit)) setCollectionEdit('');
                  }
                },
              }),
              h(
                'button',
                {
                  type: 'button',
                  className: 'vg-btn vg-btn-sm',
                  onClick: async () => {
                    if (await saveCollectionsFor(meta.id, collectionEdit)) setCollectionEdit('');
                  },
                },
                t('overview.saveCollections')
              )
            ),
            (() => {
              const rv = reviewOf(meta.review);
              return h(
                'div',
                { style: { marginTop: 8 } },
                h(
                  'div',
                  { className: 'vg-row' },
                  h('span', { className: 'vg-muted' }, t('overview.reviewTitle') + t('punct.colon')),
                  h(
                    'div',
                    { className: 'vg-seg', role: 'group', 'aria-label': t('overview.reviewAria') },
                    REVIEW_STATES.map((s) =>
                      h(
                        'button',
                        {
                          key: s,
                          type: 'button',
                          className: 'vg-seg-btn' + (rv.state === s ? ' on' : ''),
                          'aria-pressed': rv.state === s,
                          disabled: Boolean(reviewBusy || busy),
                          onClick: () => setReviewState(s),
                        },
                        t('overview.reviewState.' + s)
                      )
                    )
                  ),
                  h('span', { className: 'vg-muted' }, rv.count ? t('overview.reviewCount', { n: rv.count }) : t('overview.reviewCountNone')),
                  rv.lastReviewedAt ? h('span', { className: 'vg-muted' }, t('overview.reviewLast', { date: rv.lastReviewedAt.slice(0, 10) })) : null
                ),
                h(
                  'div',
                  { className: 'vg-row', role: 'group', 'aria-label': t('overview.reviewGradeAria') },
                  [
                    ['again', 'overview.gradeAgain'],
                    ['hard', 'overview.gradeHard'],
                    ['good', 'overview.gradeGood'],
                  ].map(([g, lk]) =>
                    h(
                      'button',
                      { key: g, type: 'button', className: 'vg-btn vg-btn-sm', disabled: Boolean(reviewBusy || busy), onClick: () => setReviewState(rv.state || 'learning', g) },
                      t(lk || 'overview.gradeGood')
                    )
                  )
                ),
                rv.dueAt ? h('div', { className: 'vg-muted' }, t('overview.reviewDue', { date: String(rv.dueAt).slice(0, 10), days: rv.intervalDays || 0 })) : null,
                h('div', { className: 'vg-hint' }, t('overview.reviewHint'))
              );
            })()
          )
        ),
        meta.desc ? h('div', { className: 'vg-card', style: { fontSize: 12, opacity: 0.75, whiteSpace: 'pre-wrap' } }, meta.desc.slice(0, 500)) : null,
        h(
          'div',
          { className: 'vg-card' },
          h('div', { style: { fontWeight: 600, marginBottom: 6 } }, t('overview.startLearning')),
          h('div', { className: 'vg-muted', style: { marginBottom: 8 } }, t('overview.learnPipeline')),
          h(
            'div',
            { className: 'vg-row' },
            h('button', { className: 'vg-btn vg-btn-primary', disabled: !!busy, onClick: () => doTabAction('summary') }, t('overview.aiSummaryBtn')),
            h('button', { className: 'vg-btn', disabled: !!busy, onClick: () => doTabAction('notes') }, t('overview.notesBtn')),
            h('button', { className: 'vg-btn', disabled: !!busy, onClick: () => doTabAction('cards') }, t('overview.cardsBtn')),
            h('button', { className: 'vg-btn', disabled: !!busy, onClick: () => doTabAction('quiz') }, t('overview.quizBtn'))
          )
        ),
        h(
          'div',
          { className: 'vg-meta', style: { marginTop: 12 } },
          h('span', null, t('overview.filesDir', { path: meta.files?.mp4 || meta.files?.audio || t('overview.noMedia') }))
        )
      );
    }

    /**
     * @param {VgStudyViewProps} props
     */
    function viewSummary(props) {
      const { current, meta, busy, doTabAction } = props;
      if (!current) return h('div', { className: 'vg-empty' }, t('view.noSelection'));
      if (!current.summary?.text)
        return h(
          'div',
          { className: 'vg-empty' },
          t('noContent.summary'),
          h('br'),
          h('button', { className: 'vg-btn vg-btn-primary', disabled: !!busy, onClick: () => doTabAction('summary') }, t('action.generateSummary'))
        );
      return h('div', { className: 'vg-doc vg-summary' }, h(Markdown, { text: current.summary.text, meta }));
    }

    /**
     * @param {VgStudyViewProps} props
     */
    function viewNotes(props) {
      const { current, meta, busy, doTabAction } = props;
      if (!current) return h('div', { className: 'vg-empty' }, t('view.noSelection'));
      const n = current.notes;
      if (!n)
        return h(
          'div',
          { className: 'vg-empty' },
          t('noContent.notes'),
          h('br'),
          h('button', { className: 'vg-btn vg-btn-primary', disabled: !!busy, onClick: () => doTabAction('notes') }, t('action.extractNotes'))
        );
      /**
       * @param {number | null | undefined} sec
       * @param {string} [title]
       */
      const ts = (sec, title) => h('span', { className: 'vg-ts', title: title || '', ...tsA11y(() => openAt(meta, sec)) }, '[' + clock(sec) + ']');
      const chapterEls = (n.chapters || []).map(
        /** @param {VgNoteChapter} c @param {number} i */ (c, i) => {
          const points = (c.points || []).map(
            /** @param {VgNotePoint} p @param {number} j */ (p, j) =>
              h(
                'li',
                { key: j },
                h('strong', null, p.title),
                t('punct.colon'),
                renderInline(p.detail, meta),
                (p.evidence || []).map(
                  /** @param {VgNoteEvidence} e @param {number} k */ (e, k) =>
                    h('span', { key: k, className: 'vg-ts', title: e.quote, ...tsA11y(() => openAt(meta, e.t)) }, '[' + clock(e.t) + ']')
                )
              )
          );
          return h(
            'div',
            { key: i, style: { marginTop: 16 } },
            h('h3', null, ts(c.start), ' ' + c.title),
            c.summary ? h('p', { style: { opacity: 0.8 } }, c.summary) : null,
            h('ul', null, points)
          );
        }
      );
      const concepts = (n.concepts || []).length
        ? h(
            'div',
            null,
            h('h2', null, t('notes.keyConcepts')),
            h(
              'ul',
              null,
              n.concepts.map(/** @param {VgNoteConcept} c @param {number} i */ (c, i) => h('li', { key: i }, h('strong', null, c.term), t('punct.colon'), c.meaning, ' ', ts(c.t)))
            )
          )
        : null;
      const formulas = (n.formulas || []).length
        ? h(
            'div',
            null,
            h('h2', null, t('notes.keyFormulas')),
            h(
              'ul',
              null,
              n.formulas.map(
                /** @param {VgNoteFormula} f @param {number} i */ (f, i) =>
                  h('li', { key: i }, h('strong', null, f.name), t('punct.colon'), f.value, f.note ? t('notes.parenthetical', { note: f.note }) : '', ' ', ts(f.t))
              )
            )
          )
        : null;
      const tips = (n.tips || []).length
        ? h(
            'div',
            null,
            h('h2', null, t('notes.tips')),
            h(
              'ul',
              null,
              n.tips.map(/** @param {string} tip @param {number} i */ (tip, i) => h('li', { key: i }, tip))
            )
          )
        : null;
      const takeaways = (n.takeaways || []).length
        ? h(
            'div',
            null,
            h('h2', null, t('notes.takeaways')),
            h(
              'ul',
              null,
              n.takeaways.map(/** @param {string} take @param {number} i */ (take, i) => h('li', { key: i }, take))
            )
          )
        : null;
      return h('div', { className: 'vg-doc' }, h('h2', null, n.title || meta.title), h('p', null, n.overview), chapterEls, concepts, formulas, tips, takeaways);
    }

    /**
     * @param {VgStudyViewProps} props
     */
    function viewMindmap(props) {
      const { current, meta, busy, doTabAction } = props;
      if (!current) return h('div', { className: 'vg-empty' }, t('view.noSelection'));
      const n = current.notes;
      if (!n || !(n.chapters || []).length)
        return h(
          'div',
          { className: 'vg-empty' },
          t('mindmap.needsNotes'),
          h('br'),
          h('button', { className: 'vg-btn vg-btn-primary', disabled: !!busy, onClick: () => doTabAction('notes') }, t('action.extractNotes'))
        );
      return h(
        'div',
        { className: 'vg-doc' },
        h('div', { className: 'vg-muted', style: { marginBottom: 8 } }, t('mindmap.timestampHint')),
        h(
          'div',
          { className: 'vg-map' },
          h('div', { className: 'vg-map-root' }, '🎯 ' + (n.title || t('mindmap.rootFallback'))),
          (n.chapters || []).map(
            /** @param {VgNoteChapter} c @param {number} i */ (c, i) =>
              h(
                'div',
                { key: i, className: 'vg-map-branch' },
                h('div', { className: 'vg-map-node' }, h('span', { className: 'vg-ts', ...tsA11y(() => openAt(meta, c.start)) }, clock(c.start)), h('strong', null, c.title)),
                (c.points || []).map(
                  /** @param {VgNotePoint} p @param {number} j */ (p, j) =>
                    h(
                      'div',
                      { key: j, className: 'vg-map-branch vg-map-leaf' },
                      h('span', { className: 'vg-ts', ...tsA11y(() => openAt(meta, p.evidence?.[0]?.t || c.start)) }, clock(p.evidence?.[0]?.t || c.start)),
                      ' ' + p.title
                    )
                )
              )
          )
        )
      );
    }

    /**
     * @param {VgCardsProps} props
     */
    function viewCards(props) {
      const { current, meta, busy, doTabAction, flashOpen, setFlashOpen } = props;
      if (!current) return h('div', { className: 'vg-empty' }, t('view.noSelection'));
      const cards = current.cards || [];
      if (!cards.length)
        return h(
          'div',
          { className: 'vg-empty' },
          t('noContent.cards'),
          h('br'),
          h('button', { className: 'vg-btn vg-btn-primary', disabled: !!busy, onClick: () => doTabAction('cards') }, t('action.generateCards'))
        );
      return h(
        'div',
        { className: 'vg-doc' },
        h('div', { className: 'vg-muted', style: { marginBottom: 6 } }, t('cards.countHint', { n: cards.length })),
        cards.map(
          /** @param {VgCard} c @param {number} i */ (c, i) => {
            const open = Boolean(flashOpen[i]);
            // The question block is a native disclosure button (Enter/Space come for
            // free). The answer region is its sibling, so the timestamp chip inside
            // it is never nested inside another button.
            const answerId = 'vg-flash-a-' + i;
            return h(
              'div',
              { key: i, className: 'vg-flash' },
              h(
                'button',
                {
                  type: 'button',
                  className: 'vg-flash-toggle',
                  'aria-expanded': open,
                  'aria-controls': answerId,
                  onClick: () => setFlashOpen(/** @param {VgFlashOpen} o */ (o) => ({ ...o, [i]: !o[i] })),
                },
                h('span', { className: 'vg-flash-q' }, i + 1 + '. ' + c.q),
                h('span', { className: 'vg-flash-tip' }, open ? t('quiz.hideAnswer') : t('cards.showAnswer') + (c.tag ? ' · ' + c.tag : ''))
              ),
              h(
                'div',
                { id: answerId },
                open
                  ? h(
                      'div',
                      { className: 'vg-flash-a' },
                      c.a,
                      c.t
                        ? h('div', { style: { marginTop: 6 } }, h('span', { className: 'vg-ts', ...tsA11y(() => openAt(meta, c.t)) }, t('cards.review', { time: clock(c.t) })))
                        : null
                    )
                  : null
              )
            );
          }
        )
      );
    }

    /**
     * @param {VgQuizProps} props
     */
    function viewQuiz(props) {
      const { current, meta, busy, doTabAction, quizShow, setQuizShow } = props;
      if (!current) return h('div', { className: 'vg-empty' }, t('view.noSelection'));
      const quiz = current.quiz || [];
      if (!quiz.length)
        return h(
          'div',
          { className: 'vg-empty' },
          t('noContent.quiz'),
          h('br'),
          h('button', { className: 'vg-btn vg-btn-primary', disabled: !!busy, onClick: () => doTabAction('quiz') }, t('action.generateQuiz'))
        );
      return h(
        'div',
        { className: 'vg-doc' },
        h('div', { className: 'vg-muted', style: { marginBottom: 8 } }, t('quiz.countHint', { n: quiz.length })),
        quiz.map(
          /** @param {VgQuizItem} q @param {number} i */ (q, i) =>
            h(
              'div',
              { key: i, className: 'vg-card' },
              h('div', { style: { fontWeight: 600, marginBottom: 6 } }, i + 1 + '. ' + q.q),
              (q.options || []).map(
                /** @param {string} o @param {number} j */ (o, j) => {
                  const letter = String.fromCharCode(65 + j);
                  const raw = String(o);
                  const shown = raw.replace(/^[A-Z][.、)．]\s*/, '');
                  const isAns = q.answer === letter || q.answer === raw || q.answer === shown;
                  return h('div', { key: j, className: 'vg-opt' + (quizShow[i] && isAns ? ' ok' : '') }, letter + '. ' + shown);
                }
              ),
              h(
                'div',
                { className: 'vg-row', style: { marginTop: 8 } },
                h(
                  'button',
                  { className: 'vg-btn vg-btn-sm', onClick: () => setQuizShow(/** @param {VgQuizShow} s */ (s) => ({ ...s, [i]: s[i] ? '' : q.answer || 'show' })) },
                  quizShow[i] ? t('quiz.hideAnswer') : t('quiz.showAnswer')
                ),
                q.t ? h('span', { className: 'vg-ts', ...tsA11y(() => openAt(meta, q.t)) }, '[' + clock(q.t) + ']') : null
              ),
              quizShow[i]
                ? h(
                    'div',
                    { style: { marginTop: 8, fontSize: 13, lineHeight: 1.7 } },
                    h('div', null, h('strong', null, t('quiz.answer')), q.answer),
                    q.explain ? h('div', null, h('strong', null, t('quiz.explain')), q.explain) : null
                  )
                : null
            )
        )
      );
    }

    /* ---------------- knowledge home: stats, review queue, concepts, recent ---------------- */
    // Tolerate older hosts / partial payloads: every field is read through a tiny guard.
    /**
     * @param {unknown} v
     */
    function homeCount(v) {
      const n = Number(v);
      return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0;
    }
    /**
     * @param {unknown} v
     * @returns {Record<string, unknown>}
     */
    function homeObj(v) {
      return /** @type {Record<string, unknown>} */ (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
    }
    /**
     * @param {unknown} v
     * @returns {unknown[]}
     */
    function homeList(v) {
      return Array.isArray(v) ? v : [];
    }
    /**
     * @param {string | null | undefined} state
     */
    function homeStateText(state) {
      return t('overview.reviewState.' + (REVIEW_STATES.includes(/** @type {string} */ (state)) ? state : 'new'));
    }

    // The home page is the default view when no video is selected: it is the
    // "what should I study now?" answer. Everything is derived from GET /knowledge-home
    // (static queue, not SM-2) and never filters the sidebar library.
    /**
     * @param {VgViewHomeProps} props
     */
    function viewHome(props) {
      const { home, library, openVideo, openFromHome, homeAll, setHomeAll, setSeek, openKb } = props;
      const hh = homeObj(home);
      const stats = homeObj(hh['stats']);
      /** @type {VgHomeQueueItem[]} */
      const queue = /** @type {VgHomeQueueItem[]} */ (homeList(hh['queue']));
      /** @type {VgHomeConcept[]} */
      const concepts = /** @type {VgHomeConcept[]} */ (homeList(hh['concepts']));
      /** @type {VgHomeRecentItem[]} */
      const recent = /** @type {VgHomeRecentItem[]} */ (homeList(hh['recent']));
      const libCount = homeList(library).length;
      const statItems = /** @type {Array<[string, string, string]>} */ ([
        ['videos', 'home.stat.videos', '🎬'],
        ['cards', 'home.stat.cards', '🃏'],
        ['quiz', 'home.stat.quiz', '✅'],
        ['chapters', 'home.stat.chapters', '📑'],
        ['concepts', 'home.stat.concepts', '💡'],
        ['reviewCount', 'home.stat.reviews', '🔁'],
      ]);
      const shownConcepts = homeAll ? concepts : concepts.slice(0, 12);
      /**
       * @param {VgHomeQueueItem} it
       */
      const goReview = (it) => {
        const target = homeCount(it.cardCount) > 0 ? 'cards' : 'quiz';
        if (typeof openFromHome === 'function') openFromHome(it.id, target);
        else openVideo(it.id);
      };
      // Opening a concept jumps to its source video *and* seeks to the concept's timestamp.
      /**
       * @param {VgHomeConcept} c
       */
      const openConcept = (c) => {
        const sec = Math.max(0, Math.floor(Number(c.t) || 0));
        const p = openVideo(c.id);
        if (p && typeof p.then === 'function') {
          return p.then(
            /** @param {VgVideo | null} data */ (data) => {
              if (data && typeof setSeek === 'function' && sec > 0) setSeek({ id: c.id, sec });
              return data;
            }
          );
        }
        if (typeof setSeek === 'function' && sec > 0) setSeek({ id: c.id, sec });
        return p;
      };

      return h(
        'div',
        { className: 'vg-home' },
        h(
          'section',
          { className: 'vg-home-hero' },
          h(
            'div',
            { className: 'vg-home-head' },
            h('div', { className: 'vg-home-eyebrow' }, t('home.eyebrow')),
            h('h2', { className: 'vg-home-title' }, t('home.title')),
            h('p', { className: 'vg-home-sub' }, t('app.emptyLine1')),
            libCount ? null : h('p', { className: 'vg-home-sub vg-home-sub-dim' }, t('app.emptyLine2'), ' ', t('home.emptyHint'))
          ),
          h(
            'div',
            { className: 'vg-stat-grid', 'aria-label': t('home.title') },
            statItems.map(([k, lk, icon]) =>
              h(
                'div',
                { key: k, className: 'vg-stat' + (k === 'reviewCount' && homeCount(stats[k]) > 0 ? ' vg-stat-hot' : '') },
                h('span', { className: 'vg-stat-ico', 'aria-hidden': 'true' }, icon),
                h('div', { className: 'vg-stat-n' }, String(homeCount(stats[k]))),
                h('div', { className: 'vg-stat-l' }, t(lk))
              )
            )
          ),
          h(
            'div',
            { className: 'vg-home-review-activity', 'aria-label': t('home.reviewActivity') },
            h('span', { className: 'vg-home-sec-h' }, t('home.reviewActivity')),
            h('span', { className: 'vg-badge' }, t('home.reviewToday', { n: homeCount(stats['reviewsToday']) })),
            h('span', { className: 'vg-badge' }, t('home.review7d', { n: homeCount(stats['reviewsLast7Days']) })),
            h(
              'span',
              { className: 'vg-home-review-bars', 'aria-hidden': 'true' },
              homeList(hh['reviewHistory']).map((d, i) => {
                const o = homeObj(d);
                const n = homeCount(o['count']);
                return h('span', { key: String(o['date'] || i), className: 'vg-review-bar' + (n > 0 ? ' vg-review-bar-on' : ''), title: String(o['date'] || '') + ' · ' + n });
              })
            )
          ),
          h('button', { type: 'button', className: 'vg-btn vg-btn-kb vg-kb-enter', onClick: () => openKb && openKb(), title: t('kb.subtitle') }, '◈ ' + t('kb.open'))
        ),
        libCount
          ? h(
              'div',
              { className: 'vg-home-cols' },
              h(
                'section',
                { className: 'vg-home-sec vg-home-sec-queue' },
                h(
                  'div',
                  { className: 'vg-home-sec-head' },
                  h('h3', { className: 'vg-home-sec-h' }, '📌 ' + t('home.queueTitle')),
                  h('span', { className: 'vg-home-sec-n' }, String(queue.length))
                ),
                h('div', { className: 'vg-hint' }, t('home.queueHint')),
                queue.length
                  ? h(
                      'ul',
                      { className: 'vg-home-list' },
                      queue.map((it, i) =>
                        h(
                          'li',
                          { key: it.id, className: 'vg-queue-item' },
                          h('span', { className: 'vg-queue-idx', 'aria-hidden': 'true' }, String(i + 1)),
                          h(
                            'div',
                            { className: 'vg-queue-main' },
                            h('button', { type: 'button', className: 'vg-link-btn vg-queue-title', onClick: () => openVideo(it.id) }, it.title || it.id),
                            h(
                              'div',
                              { className: 'vg-home-meta' },
                              h('span', { className: 'vg-platform ' + platformClass(it.platform) }, platformLabel(it.platform)),
                              h('span', null, homeStateText(it.state)),
                              h('span', null, t('home.cardsN', { n: homeCount(it.cardCount) })),
                              h('span', null, t('home.quizN', { n: homeCount(it.quiz) }))
                            )
                          ),
                          h(
                            'div',
                            { className: 'vg-queue-side' },
                            h(
                              'span',
                              { className: 'vg-badge vg-reason-' + (['new', 'due', 'stale'].includes(it.reason) ? it.reason : 'due') },
                              t('home.reason.' + (['new', 'due', 'stale'].includes(it.reason) ? it.reason : 'due'))
                            ),
                            h('button', { type: 'button', className: 'vg-btn vg-btn-sm vg-btn-primary', onClick: () => goReview(it) }, t('home.reviewNow'))
                          )
                        )
                      )
                    )
                  : h('div', { className: 'vg-muted vg-home-note' }, t('home.queueEmpty'))
              ),
              concepts.length
                ? h(
                    'section',
                    { className: 'vg-home-sec vg-home-sec-concepts' },
                    h(
                      'div',
                      { className: 'vg-home-sec-head' },
                      h('h3', { className: 'vg-home-sec-h' }, '💡 ' + t('home.conceptTitle')),
                      h('span', { className: 'vg-home-sec-n' }, String(concepts.length))
                    ),
                    h('div', { className: 'vg-hint' }, t('home.conceptHint')),
                    h(
                      'ul',
                      { className: 'vg-concept-list' },
                      shownConcepts.map((c) =>
                        h(
                          'li',
                          { key: c.term + '|' + c.id, className: 'vg-concept' },
                          h(
                            'div',
                            { className: 'vg-concept-term' },
                            h('strong', null, c.term),
                            homeCount(c.credits) > 1 ? h('span', { className: 'vg-badge vg-badge-credit' }, t('home.crossVideos', { n: homeCount(c.credits) })) : null
                          ),
                          c.meaning ? h('div', { className: 'vg-concept-meaning' }, c.meaning) : null,
                          h(
                            'button',
                            { type: 'button', className: 'vg-link-btn vg-concept-src', onClick: () => openConcept(c) },
                            t('home.fromVideo', { title: c.title || c.id }),
                            homeCount(c.t) > 0 ? ' · ' + clock(c.t) : ''
                          )
                        )
                      )
                    ),
                    concepts.length > 12
                      ? h(
                          'button',
                          { type: 'button', className: 'vg-link-btn vg-home-more', 'aria-expanded': Boolean(homeAll), onClick: () => setHomeAll(!homeAll) },
                          homeAll ? t('home.showLess') : t('home.showAll', { n: concepts.length })
                        )
                      : null
                  )
                : null
            )
          : null,
        libCount && recent.length
          ? h(
              'section',
              { className: 'vg-home-sec vg-home-sec-recent' },
              h('div', { className: 'vg-home-sec-head' }, h('h3', { className: 'vg-home-sec-h' }, '🕘 ' + t('home.recentTitle'))),
              h(
                'ul',
                { className: 'vg-home-list vg-recent-grid' },
                recent.map((it) =>
                  h(
                    'li',
                    { key: it.id, className: 'vg-recent-item' },
                    h('button', { type: 'button', className: 'vg-link-btn vg-queue-title', onClick: () => openVideo(it.id) }, it.title || it.id),
                    h(
                      'div',
                      { className: 'vg-home-meta' },
                      h('span', { className: 'vg-platform ' + platformClass(it.platform) }, platformLabel(it.platform)),
                      h('span', null, homeStateText(it.state)),
                      h('span', null, t('home.cardsN', { n: homeCount(it.cardCount) })),
                      h('span', null, t('home.quizN', { n: homeCount(it.quiz) }))
                    )
                  )
                )
              )
            )
          : null
      );
    }

    /* ---------------- in-page media player ----------------
     * Renders local media from GET /media (Range-capable). It is a pure view: the
     * media ref and seek effect live in state.js (hooks are only allowed there).
     * Timestamp chips call openAt -> activePlayer.seek -> state.seek -> effect here.
     */
    /**
     * @param {VgMeta | null | undefined} meta
     */
    function mediaKind(meta) {
      const f = meta && meta.files && typeof meta.files === 'object' ? meta.files : null;
      if (!f) return '';
      if (f.mp4 || f.video) return 'video';
      if (f.audio) return 'audio';
      return '';
    }

    /**
     * @param {VgPlayerBarProps} props
     */
    function playerBar(props) {
      const { meta, mediaRef, seek } = props;
      if (!meta) return null;
      const kind = mediaKind(meta);
      if (!kind) return null;
      const src = API + '/media?id=' + encodeURIComponent(meta.id) + '&kind=' + kind;
      const active = seek && seek.id === meta.id ? seek.sec : null;
      const common = { ref: mediaRef, controls: true, preload: 'metadata', className: 'vg-player', src, style: { width: '100%' } };
      return h(
        'div',
        { className: 'vg-player-bar' },
        kind === 'video' ? h('video', { ...common, 'aria-label': t('player.label') }) : h('audio', { ...common, 'aria-label': t('player.audioLabel') }),
        h(
          'div',
          { className: 'vg-player-meta' },
          h('span', { className: 'vg-player-time' }, active !== null ? '[' + clock(active) + ']' : ''),
          h('span', { className: 'vg-hint' }, t('player.hint'))
        )
      );
    }

    /**
     * @param {VgTranscriptProps} props
     */
    function viewTranscript(props) {
      const { current, meta } = props;
      if (!current) return h('div', { className: 'vg-empty' }, t('view.noSelection'));
      const segs = current.transcript?.segments || [];
      if (!segs.length) return h('div', { className: 'vg-empty' }, t('transcript.empty'));
      return h(
        'div',
        { className: 'vg-doc' },
        h('div', { className: 'vg-muted', style: { marginBottom: 8 } }, t('transcript.sourceHint', { source: meta.transcriptSource || '', n: segs.length })),
        segs.map(
          /** @param {VgTranscriptSegment} s @param {number} i */ (s, i) =>
            h(
              'div',
              { key: i, style: { display: 'flex', gap: 10, margin: '5px 0', alignItems: 'baseline' } },
              h(
                'span',
                {
                  className: 'vg-ts',
                  style: { flex: 'none' },
                  role: 'button',
                  tabIndex: 0,
                  onKeyDown: /** @param {VgKeyEvent} e */ (e) => {
                    if (isActivationKey(e)) {
                      e.preventDefault();
                      openAt(meta, s.start);
                    }
                  },
                  onClick: () => openAt(meta, s.start),
                },
                clock(s.start)
              ),
              h('span', { style: { flex: 1 } }, s.text)
            )
        )
      );
    }

    /**
     * @param {VgAskProps} props
     */
    function viewAsk(props) {
      const { current, meta, question, setQuestion, ask, askBusy } = props;
      if (!current) return h('div', { className: 'vg-empty' }, t('view.noSelection'));
      const chat = current.chat || [];
      return h(
        'div',
        { className: 'vg-chat' },
        h('div', { className: 'vg-muted' }, t('ask.intro')),
        chat.length
          ? chat.map(
              /** @param {VgChatEntry} c @param {number} i */ (c, i) =>
                h(
                  'div',
                  { key: i },
                  h('div', { className: 'vg-q' }, c.q),
                  h('div', { className: 'vg-a' }, c.a),
                  c.citations?.length
                    ? h(
                        'details',
                        { style: { fontSize: 11, opacity: 0.65, marginBottom: 8 } },
                        h('summary', null, t('ask.citations', { n: c.citations.length })),
                        c.citations.map(
                          /** @param {VgCitation} ct @param {number} j */ (ct, j) =>
                            h(
                              'div',
                              { key: j },
                              h(
                                'span',
                                {
                                  className: 'vg-ts',
                                  role: 'button',
                                  tabIndex: 0,
                                  onKeyDown: /** @param {VgKeyEvent} e */ (e) => {
                                    if (isActivationKey(e)) {
                                      e.preventDefault();
                                      openAt(meta, ct.t);
                                    }
                                  },
                                  onClick: () => openAt(meta, ct.t),
                                },
                                '[' + clock(ct.t) + ']'
                              ),
                              ' ' + ct.text
                            )
                        )
                      )
                    : null
                )
            )
          : h('div', { className: 'vg-empty', style: { padding: '30px 0' } }, t('ask.examples')),
        h(
          'div',
          { className: 'vg-askbar' },
          h('input', {
            className: 'vg-input',
            'aria-label': t('ask.placeholder'),
            placeholder: t('ask.placeholder'),
            value: question,
            onChange: /** @param {VgValueEvent} e */ (e) => setQuestion(e.target.value),
            onKeyDown: /** @param {VgKeyEvent} e */ (e) => {
              if (e.key === 'Enter' && !isImeComposing(e)) ask();
            },
            disabled: askBusy,
          }),
          h('button', { className: 'vg-btn vg-btn-primary', onClick: ask, disabled: askBusy || !question.trim() }, askBusy ? t('ask.thinking') : t('ask.submit'))
        )
      );
    }

    /** Measured progress percent (0-100) from a host job.progress object, or null when unknown.
     * @param {VgProgress | null | undefined} p
     */
    function progressPercent(p) {
      if (!p || p.mode !== 'measured') return null;
      if (typeof p.current === 'number' && typeof p.total === 'number' && p.total > 0) {
        return Math.max(0, Math.min(100, Math.round((p.current / p.total) * 100)));
      }
      if (typeof p.percent === 'number' && isFinite(p.percent)) {
        const n = p.percent <= 1 ? p.percent * 100 : p.percent;
        return Math.max(0, Math.min(100, Math.round(n)));
      }
      return null;
    }

    /** Accessible progress block for the running job. Always renders a progressbar while running.
     * @param {VgProgress | null | undefined} p
     * @param {string} [busy]
     */
    function progressBlock(p, busy) {
      const measured = Boolean(p && p.mode === 'measured');
      const pct = measured ? progressPercent(p) : null;
      const hasPct = pct !== null;
      // Prefer the host's i18n key so the phase follows the active UI locale; fall
      // back to the host's Chinese label for older hosts without phaseKey.
      const phase = (p && p.phaseKey && t(p.phaseKey, p.phaseParams)) || (p && p.phase) || busy || t('progress.defaultPhase');
      const barProps = {
        className: 'vg-progress' + (hasPct ? '' : ' vg-progress-indeterminate'),
        role: 'progressbar',
        'aria-label': t('progress.ariaLabel'),
        'aria-valuemin': hasPct ? 0 : undefined,
        'aria-valuemax': hasPct ? 100 : undefined,
        'aria-valuenow': hasPct ? pct : undefined,
        'aria-valuetext': hasPct ? phase + ' ' + pct + '%' : phase,
      };
      return h(
        'div',
        barProps,
        h(
          'div',
          { className: 'vg-progress-meta' },
          h('span', { className: 'vg-progress-phase' }, phase),
          hasPct ? h('span', { className: 'vg-progress-pct' }, pct + '%') : h('span', { className: 'vg-progress-pct' }, t('progress.running'))
        ),
        h('div', { className: 'vg-progress-track' }, h('div', { className: 'vg-progress-fill', style: hasPct ? { width: pct + '%' } : undefined })),
        measured && p && typeof p.current === 'number' && typeof p.total === 'number'
          ? h('div', { className: 'vg-progress-sub' }, t('progress.doneCount', { current: p.current, total: p.total }))
          : h('div', { className: 'vg-progress-sub' }, t('progress.working'))
      );
    }

    /** Human label for a job-history action; unknown actions fall back to the raw id.
     * @param {string} [action]
     */
    function jobActionLabel(action) {
      const key = 'jobs.action.' + String(action || '').replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      const s = t(key);
      return s === key ? String(action || '') : s;
    }
    /** A short one-line summary of what a history row worked on (question / video / url).
     * @param {VgJobInfo | null | undefined} j
     */
    function jobHistoryTarget(j) {
      const p = (j && j.params) || {};
      const raw = p.question || p.url || p.id || p.title || '';
      const s = String(raw || '');
      return s.length > 90 ? s.slice(0, 89) + '…' : s;
    }
    /**
     * @param {VgJobHistoryListProps} props
     */
    function jobHistoryList(props) {
      const { jobHistory, jobHistoryBusy, jobHistoryMsg, jobHistoryErr, loadJobHistory, clearJobHistory } = props;
      const list = Array.isArray(jobHistory) ? jobHistory : [];
      const settledCount = list.filter((j) => j && j.status !== 'running').length;
      /**
       * @param {VgJobInfo | null | undefined} j
       */
      const stamp = (j) =>
        String((j && (j.startedAt || j.finishedAt)) || '')
          .slice(0, 16)
          .replace('T', ' ');
      return h(
        'div',
        { className: 'vg-job-history' },
        h(
          'div',
          { className: 'vg-job-history-head' },
          h('div', { className: 'vg-job-history-title' }, t('jobs.historyTitle')),
          h(
            'div',
            { className: 'vg-job-history-actions' },
            h('button', { type: 'button', className: 'vg-btn vg-btn-sm', onClick: () => loadJobHistory && loadJobHistory(), disabled: jobHistoryBusy }, t('jobs.refresh')),
            h(
              'button',
              { type: 'button', className: 'vg-btn vg-btn-sm', onClick: () => clearJobHistory && clearJobHistory(), disabled: jobHistoryBusy || !settledCount },
              t('jobs.clear')
            )
          )
        ),
        jobHistoryMsg ? h('div', { className: 'vg-banner', role: 'status' }, jobHistoryMsg) : null,
        jobHistoryErr ? h('div', { className: 'vg-banner err', role: 'alert' }, jobHistoryErr) : null,
        list.length
          ? h(
              'ul',
              { className: 'vg-job-list' },
              list.map((j) => {
                const jlogs = Array.isArray(j.logs) ? j.logs : [];
                const target = jobHistoryTarget(j);
                const status = String((j && j.status) || '');
                const errMsg = j && j.error && (j.error.message || j.error.code) ? String(j.error.message || j.error.code) : '';
                return h(
                  'li',
                  { key: j.id || j.startedAt || Math.random(), className: 'vg-job-item vg-job-item-' + status },
                  h(
                    'div',
                    { className: 'vg-job-item-main' },
                    h('span', { className: 'vg-job-action' }, jobActionLabel(j.action)),
                    h('span', { className: 'vg-job-state vg-job-state-' + status }, t('jobs.status.' + status)),
                    h('span', { className: 'vg-job-when' }, t('jobs.startedAt', { time: stamp(j) }))
                  ),
                  target ? h('div', { className: 'vg-job-target' }, target) : null,
                  errMsg ? h('div', { className: 'vg-job-error' }, errMsg) : null,
                  jlogs.length
                    ? h('details', { className: 'vg-job-details' }, h('summary', null, t('jobs.logs', { n: jlogs.length })), h('pre', { className: 'vg-log' }, jlogs.join('\n')))
                    : null
                );
              })
            )
          : h('div', { className: 'vg-muted' }, jobHistoryBusy ? t('jobs.loading') : t('jobs.empty'))
      );
    }

    /**
     * @param {VgProgressViewProps} props
     */
    function viewProgress(props) {
      const { busy, error, activeJobId, cancelJob, logs, setTab, jobProgress } = props;
      const running = Boolean(busy);
      const progress = running && jobProgress && typeof jobProgress === 'object' ? jobProgress : null;
      return h(
        'div',
        { className: 'vg-doc', style: { paddingTop: 10 } },
        h('div', { style: { fontSize: 15, fontWeight: 600, marginBottom: 10 } }, busy || (error ? t('progress.notFinished') : t('progress.noTask'))),
        running ? progressBlock(progress, busy) : null,
        error && !busy ? h('div', { className: 'vg-banner err', role: 'alert', style: { marginBottom: 10 } }, error) : null,
        running && activeJobId
          ? h('div', { className: 'vg-row', style: { marginBottom: 8 } }, h('button', { type: 'button', className: 'vg-btn', onClick: cancelJob }, t('progress.cancel')))
          : null,
        h('div', { className: 'vg-muted' }, t('progress.whisperHint')),
        h('div', { className: 'vg-log', role: 'log', 'aria-live': 'polite', 'aria-label': t('progress.logAria') }, (logs.length ? logs : [t('progress.waitingLogs')]).join('\n')),
        h(jobHistoryList, props),
        // Always offer a way back when idle, even if no video is loaded (e.g. a
        // learn job failed before the first ingest produced a current video).
        !running
          ? h(
              'div',
              { className: 'vg-row', style: { marginTop: 12 } },
              h('button', { type: 'button', className: 'vg-btn', onClick: () => setTab('overview') }, t('progress.backOverview'))
            )
          : null
      );
    }

    /**
     * @param {VgPartialBannerProps} props
     */
    function partialBanner(props) {
      const { partial, current, doTabAction, setPartial } = props;
      if (!partial || !current || partial.id !== current.meta.id) return null;
      return h(
        'div',
        { className: 'vg-banner err', role: 'alert', style: { marginBottom: 10 } },
        t('partial.failed', { labels: partial.fails.map(/** @param {VgPartialFail} f */ (f) => f.label).join(t('list.separator')) }),
        h(
          'button',
          {
            type: 'button',
            className: 'vg-btn vg-btn-sm',
            onClick: async () => {
              for (const f of partial.fails) {
                const action = f.key.replace('Error', '');
                await doTabAction(action);
              }
              setPartial(null);
            },
          },
          t('partial.retry')
        ),
        h('button', { type: 'button', className: 'vg-btn vg-btn-sm', onClick: () => setPartial(null) }, t('common.close'))
      );
    }

    /* ---------------- knowledge base: semantic search, whole-library Q&A and index data ---------------- */
    /**
     * @param {string} kind
     */
    function kbKindLabel(kind) {
      const key = 'kb.result.kind.' + kind;
      const s = t(key);
      return s === key ? kind : s;
    }
    /**
     * @param {string} mode
     */
    function kbModeLabel(mode) {
      return mode === 'hybrid' ? t('kb.search.mode.auto') : mode === 'semantic' ? t('kb.search.mode.semantic') : t('kb.search.mode.keyword');
    }
    /** Only the active KB filters, as URL query params (blank values are omitted).
     * @param {VgKbFilters | null | undefined} [f]
     */
    function kbFilterQuery(f) {
      const x = /** @type {VgKbFilters} */ (f || {});
      let out = '';
      if (x.platform && x.platform !== 'all') out += '&platform=' + encodeURIComponent(x.platform);
      if (x.tag) out += '&tag=' + encodeURIComponent(x.tag);
      if (x.collection) out += '&collection=' + encodeURIComponent(x.collection);
      return out;
    }
    /** The same filters as the POST /jobs body for ask-all (host reads platform/tag/collection).
     * @param {VgKbFilters | null | undefined} [f]
     */
    function kbFilterParams(f) {
      const x = /** @type {VgKbFilters} */ (f || {});
      const out = {};
      if (x.platform && x.platform !== 'all') out.platform = x.platform;
      if (x.tag) out.tag = x.tag;
      if (x.collection) out.collection = x.collection;
      return out;
    }

    /**
     * @param {VgKbSearchPaneProps} props
     */
    function kbSearchPane(props) {
      const { query, setQuery, mode, setMode, busy, res, err, runSearch, library, filters, setFilter } = props;
      const samples = [t('kb.search.sample1'), t('kb.search.sample2'), t('kb.search.sample3')];
      /** @type {Array<[string, string, string]>} */
      const modes = [
        ['auto', 'kb.search.mode.auto', 'kb.search.hint.auto'],
        ['semantic', 'kb.search.mode.semantic', 'kb.search.hint.semantic'],
        ['keyword', 'kb.search.mode.keyword', 'kb.search.hint.keyword'],
      ];
      const hits = (res && res.hits) || [];
      const activeMode = res ? res.mode || '' : '';
      const sampleChips = h(
        'div',
        { className: 'vg-kb-samples' },
        h('span', { className: 'vg-kb-samples-label' }, t('kb.search.samples')),
        samples.map((s) =>
          h(
            'button',
            {
              key: s,
              type: 'button',
              className: 'vg-kb-sample',
              onClick: () => {
                setQuery(s);
                runSearch(s);
              },
            },
            s
          )
        )
      );
      return h(
        'div',
        { className: 'vg-kb-pane' },
        h(
          'div',
          { className: 'vg-kb-searchbox' },
          h(
            'div',
            { className: 'vg-kb-searchwrap' },
            h('span', { className: 'vg-kb-search-ico' }, kbIcon('search', 17)),
            h('input', {
              className: 'vg-input vg-kb-input',
              type: 'search',
              value: query,
              placeholder: t('kb.search.placeholder'),
              'aria-label': t('kb.search.aria'),
              onChange: /** @param {VgValueEvent} e */ (e) => setQuery(e.target.value),
              onKeyDown: /** @param {VgKeyEvent} e */ (e) => {
                if (e.key === 'Enter' && !isImeComposing(e)) runSearch();
              },
            })
          ),
          h(
            'button',
            { type: 'button', className: 'vg-btn vg-btn-primary vg-kb-go', onClick: () => runSearch(), disabled: busy || !String(query || '').trim() },
            busy ? t('kb.search.busy') : t('kb.search.button')
          )
        ),
        h(
          'div',
          { className: 'vg-kb-modes' },
          h(
            'div',
            { className: 'vg-kb-seg', role: 'group', 'aria-label': t('kb.search.modeAria') },
            modes.map(([k, labelKey]) =>
              h('button', { key: k, type: 'button', className: 'vg-kb-segbtn' + (mode === k ? ' on' : ''), 'aria-pressed': mode === k, onClick: () => setMode(k) }, t(labelKey))
            )
          ),
          h('span', { className: 'vg-kb-hint' }, t((modes.find((m) => m[0] === mode) || /** @type {[string, string, string]} */ (modes[0]))[2]))
        ),
        h(kbFilterBar, { library, filters, setFilter, disabled: busy }),
        err ? h('div', { className: 'vg-banner err', role: 'alert' }, err) : null,
        res && res.degraded ? h('div', { className: 'vg-banner', role: 'status' }, t('kb.search.degraded', { reason: res.reason || '' })) : null,
        res
          ? h(
              'div',
              { className: 'vg-kb-results' },
              h(
                'div',
                { className: 'vg-kb-results-head' },
                kbIcon('search', 13),
                h('span', null, t('kb.search.summary', { q: res.query, n: hits.length, mode: kbModeLabel(activeMode), ms: Number(res.tookMs) || 0 }))
              ),
              hits.length
                ? hits.map(/** @param {VgKbHit} hit @param {number} i */ (hit, i) => kbHitCard(hit, i, props.openHit))
                : h(
                    'div',
                    { className: 'vg-kb-none' },
                    h('div', { className: 'vg-kb-none-title' }, t('kb.search.none')),
                    h('div', { className: 'vg-kb-hint' }, t('kb.search.noneHint')),
                    sampleChips
                  )
            )
          : h(
              'div',
              { className: 'vg-kb-empty' },
              h('span', { className: 'vg-kb-empty-ico' }, kbIcon('spark', 22)),
              h('div', { className: 'vg-kb-empty-title' }, t('kb.search.emptyTitle')),
              h('div', { className: 'vg-kb-hint' }, t('kb.search.emptySub')),
              sampleChips
            )
      );
    }

    /**
     * @param {VgKbAppProps} props
     */
    function KbApp(props) {
      const kbProps = props || {};
      const [sect, setSect] = useState('search');
      const [status, setStatus] = useState(/** @type {VgKbStatus | null} */ (null));
      const [statusErr, setStatusErr] = useState('');
      const [query, setQuery] = useState('');
      const [mode, setMode] = useState('auto');
      const [busy, setBusy] = useState(false);
      const [res, setRes] = useState(/** @type {VgKbSearchResult | null} */ (null));
      const [err, setErr] = useState('');
      const [askQ, setAskQ] = useState('');
      const [askBusy, setAskBusy] = useState(false);
      const [askRes, setAskRes] = useState(/** @type {VgAskAllResult | null} */ (null));
      const [askErr, setAskErr] = useState('');
      const [askProgress, setAskProgress] = useState(/** @type {VgProgress | null} */ (null));
      const [askLogs, setAskLogs] = useState(/** @type {string[]} */ ([]));
      const [askJobId, setAskJobId] = useState('');
      const [askCancelling, setAskCancelling] = useState(false);
      const [filtersLocal, setFiltersLocal] = useState(/** @type {VgKbFilters} */ ({ platform: 'all', tag: '', collection: '' }));
      // Sidebar library filters are the single source of truth when StudyApp passes them
      // (P2-12): a change on either side is reflected on the other. Standalone use keeps local state.
      const filters = kbProps.filters || filtersLocal;
      const [reindexing, setReindexing] = useState(false);
      const [reindexLog, setReindexLog] = useState('');
      const [reindexErr, setReindexErr] = useState('');
      // Embedding settings form (data pane) lives here: pane components stay hook-free so
      // their state is owned by one stable component (KbApp) across tab switches.
      const [embDraft, setEmbDraft] = useState(/** @type {VgEmbeddingDraft | null} */ (null));
      const [embSaving, setEmbSaving] = useState(false);
      const [embMsg, setEmbMsg] = useState('');
      const aliveRef = useRef(true);
      const seqRef = useRef(0);
      const askSeqRef = useRef(0);
      const askRef = useRef(false);
      const reindexRef = useRef(false);

      /**
       * @param {boolean} [probe]
       */
      async function loadStatus(probe) {
        try {
          const data = /** @type {VgKbStatus} */ (await apiGet('kb/status' + (probe === false ? '?probe=0' : '')));
          if (!aliveRef.current) return;
          setStatus(data);
          setStatusErr('');
          setEmbDraft(
            (prev) =>
              prev || {
                embeddingProvider: data.provider || 'ollama',
                embeddingBaseUrl: data.baseUrl || 'http://127.0.0.1:11434',
                embeddingModel: data.model || 'qwen3-embedding:0.6b',
              }
          );
        } catch (e) {
          if (aliveRef.current) setStatusErr(t('kb.loadFail', { message: errorText(e) }));
        }
      }

      useEffect(() => {
        aliveRef.current = true;
        loadStatus();
        // A mount-time orphan resume (state.js) may have a finished ask-all answer waiting.
        const seed = kbProps.askSeedRef && kbProps.askSeedRef.current;
        if (seed && seed.result && kbProps.askSeedRef) {
          kbProps.askSeedRef.current = null;
          setSect('ask');
          setAskQ(seed.question || '');
          setAskRes(seed.result);
        }
        return () => {
          aliveRef.current = false;
        };
      }, []);

      /**
       * @param {string} [qOverride]
       */
      async function runSearch(qOverride) {
        const q = String(qOverride !== undefined ? qOverride : query).trim();
        if (!q || busy) return;
        const seq = ++seqRef.current;
        setBusy(true);
        setErr('');
        try {
          const data = /** @type {VgKbSearchResult} */ (
            await apiGet('kb/search?q=' + encodeURIComponent(q) + '&mode=' + encodeURIComponent(mode) + '&limit=20' + kbFilterQuery(filters))
          );
          if (seq !== seqRef.current || !aliveRef.current) return;
          setRes(data);
        } catch (e) {
          if (seq === seqRef.current) setErr(t('kb.search.fail', { message: errorText(e) }));
        } finally {
          if (seq === seqRef.current) setBusy(false);
        }
      }

      /**
       * @param {string} [qOverride]
       */
      async function runAsk(qOverride) {
        const q = String(qOverride !== undefined ? qOverride : askQ).trim();
        if (!q || askBusy || askRef.current) return;
        askRef.current = true;
        const seq = ++askSeqRef.current;
        setAskBusy(true);
        setAskErr('');
        setAskRes(null);
        setAskProgress(null);
        setAskLogs([]);
        setAskCancelling(false);
        try {
          const job = /** @type {VgJobInfo} */ (await apiPost('jobs', { action: 'ask-all', question: q, ...kbFilterParams(filters) }));
          if (seq !== askSeqRef.current || !aliveRef.current) return;
          setAskJobId(job.id || '');
          /** @type {VgJobDetail | null} */
          let cur = null;
          for (let i = 0; i < 6000; i++) {
            if (seq !== askSeqRef.current || !aliveRef.current) return;
            cur = /** @type {VgJobDetail} */ (await apiGet('job?id=' + encodeURIComponent(job.id)));
            if (seq !== askSeqRef.current || !aliveRef.current) return;
            setAskLogs(Array.isArray(cur.logs) ? cur.logs.slice(-30) : []);
            setAskProgress(cur.status === 'running' && cur.progress && typeof cur.progress === 'object' ? cur.progress : null);
            if (cur.status === 'done') break;
            if (cur.status === 'cancelled') {
              const err = /** @type {VgError} */ (new Error(t('job.cancelled')));
              err.code = 'CANCELLED';
              throw err;
            }
            if (cur.status === 'error' || cur.status === 'interrupted') {
              const jerr = /** @type {VgError} */ (new Error((cur.error && cur.error.message) || t('job.failed')));
              if (cur.error && cur.error.code) jerr.code = cur.error.code;
              throw jerr;
            }
            await new Promise((resolve) => setTimeout(resolve, 1200));
          }
          if (!cur || cur.status !== 'done') throw new Error(t('job.timeout'));
          if (seq !== askSeqRef.current || !aliveRef.current) return;
          setAskRes(/** @type {VgAskAllResult | null} */ (cur.result || null));
        } catch (e) {
          if (seq === askSeqRef.current && /** @type {VgErrorLike} */ (e).code !== 'CANCELLED') setAskErr(t('kb.ask.fail', { message: errorText(e) }));
        } finally {
          askRef.current = false;
          if (seq === askSeqRef.current) {
            setAskBusy(false);
            setAskJobId('');
            setAskProgress(null);
            setAskCancelling(false);
          }
        }
      }

      async function cancelAsk() {
        if (!askJobId || askCancelling) return;
        setAskCancelling(true);
        try {
          await apiPost('jobs/cancel', { id: askJobId });
        } catch (e) {
          if (aliveRef.current) setAskErr(t('kb.ask.fail', { message: errorText(e) }));
        }
      }

      async function runReindex() {
        if (reindexing || reindexRef.current) return;
        // Another job already owns the shared runner (and the host write lock, if it is a writer):
        // runJob would silently refuse, so explain it here instead of doing nothing on click.
        if (kbProps.busy) {
          setReindexErr(t('error.code.jobConflict'));
          return;
        }
        // P2-2: reindex runs through the shared job runner so it shows on the progress tab
        // (measured progress + logs), can be cancelled, and obeys the host's global write lock.
        // A conflict/failure sets the shared error banner (rendered in the KB data pane too);
        // a user cancel is not an error and leaves no "completed" message.
        reindexRef.current = true;
        setReindexing(true);
        setReindexErr('');
        setReindexLog('');
        try {
          const runner = kbProps.runJob;
          const done = typeof runner === 'function' ? await runner('reindex', { force: true }, t('kb.reindexing')) : null;
          // null = cancelled, failed, or refused by a running job: runJob already set the shared
          // error banner for a failure (rendered above the view and in the data pane); a user
          // cancel stays silent and never shows a completion message.
          if (!done) return;
          const r = /** @type {VgReindexResult} */ (done.result || {});
          await loadStatus();
          if (aliveRef.current) setReindexLog(t('kb.reindexDone', { chunks: r.chunks || 0, embedded: r.embedded || 0, reused: r.reused || 0, dim: r.dim || 0 }));
        } catch (e) {
          if (aliveRef.current) setReindexErr(t('kb.reindexFail', { message: errorText(e) }));
        } finally {
          reindexRef.current = false;
          if (aliveRef.current) setReindexing(false);
        }
      }

      async function saveEmbedding() {
        if (embSaving) return;
        const d = /** @type {Partial<VgEmbeddingDraft>} */ (embDraft || {});
        setEmbSaving(true);
        setEmbMsg('');
        try {
          await apiPost('settings', {
            embeddingProvider: d.embeddingProvider,
            embeddingBaseUrl: String(d.embeddingBaseUrl || '').trim(),
            embeddingModel: String(d.embeddingModel || '').trim(),
          });
          if (aliveRef.current) setEmbMsg(t('kb.data.saved'));
          await loadStatus();
        } catch (e) {
          if (aliveRef.current) setEmbMsg(t('kb.data.saveFail', { message: errorText(e) }));
        } finally {
          if (aliveRef.current) setEmbSaving(false);
        }
      }

      /**
       * @param {VgKbHitRef} hit
       */
      function openHit(hit) {
        if (typeof kbProps.onOpenHit === 'function') kbProps.onOpenHit(hit);
      }
      /**
       * @param {VgCrossSource} src
       */
      function openSource(src) {
        const seg = (src && src.segments && src.segments[0]) || { start: 0 };
        openHit({ id: src.id, start: seg.start || 0, kind: 'transcript', title: src.title });
      }
      /**
       * @param {string} key
       * @param {string} value
       */
      function setFilter(key, value) {
        if (typeof kbProps.onFilterChange === 'function') kbProps.onFilterChange(key, value);
        else setFiltersLocal((prev) => ({ ...prev, [key]: value }));
      }

      /** @type {Array<[string, string, string]>} */
      const tabs = [
        ['search', 'kb.tab.search', 'search'],
        ['ask', 'kb.tab.ask', 'spark'],
        ['data', 'kb.tab.data', 'bytes'],
      ];
      const tabKeys = tabs.map(([k]) => k);
      return h(
        'div',
        { className: 'vg-kb' },
        h(
          'header',
          { className: 'vg-kb-hero' },
          h(
            'div',
            { className: 'vg-kb-hero-main' },
            h(
              'div',
              { className: 'vg-kb-brand' },
              h('span', { className: 'vg-kb-logo', 'aria-hidden': 'true' }, kbIcon('spark', 24)),
              h('div', null, h('div', { className: 'vg-kb-eyebrow' }, t('kb.eyebrow')), h('h1', { className: 'vg-kb-title' }, t('kb.title')))
            ),
            h('p', { className: 'vg-kb-sub' }, t('kb.subtitle')),
            h(
              'div',
              { className: 'vg-kb-statusrow' },
              kbStatusPill(status),
              status && status.model ? h('span', { className: 'vg-kb-chip' }, status.model + (status.dim ? ' · ' + status.dim + 'd' : '')) : null,
              status && status.provider === 'ollama' && status.probe && status.probe.ms ? h('span', { className: 'vg-kb-hint' }, t('kb.data.probe', { ms: status.probe.ms })) : null
            )
          ),
          h(
            'div',
            { className: 'vg-kb-hero-actions' },
            kbProps.canGoStudy
              ? h('button', { type: 'button', className: 'vg-btn vg-btn-sm vg-kb-back', onClick: () => kbProps.openStudy && kbProps.openStudy() }, t('kb.back'))
              : null,
            h(
              'button',
              { type: 'button', className: 'vg-btn vg-btn-sm vg-kb-refresh', onClick: () => loadStatus(), title: t('kb.refresh'), 'aria-label': t('kb.refresh') },
              kbIcon('refresh', 14)
            ),
            h(
              'button',
              { type: 'button', className: 'vg-btn vg-btn-primary', onClick: runReindex, disabled: reindexing || !status || !status.enabled },
              reindexing ? t('kb.reindexing') : '⚡ ' + t('kb.reindex')
            )
          )
        ),
        statusErr ? h('div', { className: 'vg-banner err', role: 'alert' }, statusErr) : null,
        kbStatCards(status),
        h(
          'div',
          { className: 'vg-kb-tabs', role: 'tablist', 'aria-label': t('kb.tablistAria') },
          tabs.map(([k, lk, ico]) =>
            h(
              'button',
              { key: k, className: 'vg-kb-tab' + (sect === k ? ' on' : ''), ...tabButtonProps('kb', k, sect === k, tabKeys, setSect) },
              kbIcon(ico, 14),
              h('span', null, t(lk))
            )
          )
        ),
        h(
          'div',
          { className: 'vg-kb-panel', role: 'tabpanel', id: 'vg-kb-panel', 'aria-labelledby': 'vg-kb-tab-' + sect },
          sect === 'search'
            ? h(kbSearchPane, { query, setQuery, mode, setMode, busy, res, err, runSearch, openHit, library: kbProps.library, filters, setFilter })
            : sect === 'ask'
              ? h(kbAskPane, {
                  askQ,
                  setAskQ,
                  askBusy,
                  askRes,
                  askErr,
                  askProgress,
                  askLogs,
                  canCancel: Boolean(askJobId) && !askCancelling,
                  runAsk,
                  cancelAsk,
                  openHit,
                  openSource,
                  library: kbProps.library,
                  filters,
                  setFilter,
                })
              : h(kbDataPane, {
                  status,
                  loadStatus,
                  reindexing,
                  reindexLog,
                  reindexErr,
                  runReindex,
                  error: kbProps.error || '',
                  progress: kbProps.jobProgress || null,
                  logs: kbProps.logs || [],
                  cancelReindex: () => kbProps.cancelJob && kbProps.cancelJob(),
                  draft: embDraft || { embeddingProvider: 'ollama', embeddingBaseUrl: 'http://127.0.0.1:11434', embeddingModel: 'qwen3-embedding:0.6b' },
                  setDraft: setEmbDraft,
                  saving: embSaving,
                  msg: embMsg,
                  saveEmbedding,
                })
        )
      );
    }
    /* ---------------- knowledge base: presentational pieces shared by the search and ask panes ---------------- */
    /** Tiny inline icon set: one stroke-based svg per concept (no icon font dependency).
     * @param {string} name
     * @param {number} [size]
     */
    function kbIcon(name, size) {
      const s = size || 16;
      const p = { stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' };
      /** @type {import('react').ReactNode[]} */
      let kids;
      if (name === 'search') kids = [h('circle', { key: 0, cx: 11, cy: 11, r: 7, ...p }), h('path', { key: 1, d: 'M20.2 20.2 16 16', ...p })];
      else if (name === 'video') kids = [h('rect', { key: 0, x: 3, y: 5, width: 18, height: 14, rx: 3.5, ...p }), h('path', { key: 1, d: 'M10 9.3 15.4 12 10 14.7z', ...p })];
      else if (name === 'chunk') kids = [h('path', { key: 0, d: 'M5 7h14M5 12h9M5 17h12', ...p })];
      else if (name === 'spark') kids = [h('path', { key: 0, d: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z', ...p })];
      else if (name === 'dim')
        kids = [
          h('rect', { key: 0, x: 4, y: 4, width: 6, height: 6, rx: 1.5, ...p }),
          h('rect', { key: 1, x: 14, y: 4, width: 6, height: 6, rx: 1.5, ...p }),
          h('rect', { key: 2, x: 4, y: 14, width: 6, height: 6, rx: 1.5, ...p }),
          h('rect', { key: 3, x: 14, y: 14, width: 6, height: 6, rx: 1.5, ...p }),
        ];
      else if (name === 'bytes')
        kids = [
          h('ellipse', { key: 0, cx: 12, cy: 6, rx: 7, ry: 2.8, ...p }),
          h('path', { key: 1, d: 'M5 6v12c0 1.6 3.1 2.8 7 2.8s7-1.2 7-2.8V6M5 12c0 1.6 3.1 2.8 7 2.8s7-1.2 7-2.8', ...p }),
        ];
      else if (name === 'play') kids = [h('path', { key: 0, d: 'M8 5.5v13l11-6.5z', fill: 'currentColor', stroke: 'none' })];
      else if (name === 'back') kids = [h('path', { key: 0, d: 'M19 12H5M11 18l-6-6 6-6', ...p })];
      else if (name === 'refresh') kids = [h('path', { key: 0, d: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7', ...p })];
      else if (name === 'bolt') kids = [h('path', { key: 0, d: 'M13 2 4.5 14H11l-1 8 9-12h-6.5z', ...p })];
      else if (name === 'clock') kids = [h('circle', { key: 0, cx: 12, cy: 12, r: 8.5, ...p }), h('path', { key: 1, d: 'M12 7.5V12l3 2', ...p })];
      else kids = [h('circle', { key: 0, cx: 12, cy: 12, r: 8, ...p }), h('path', { key: 1, d: 'M12 8v4l2.6 1.6', ...p })];
      return h('svg', { width: s, height: s, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true', className: 'vg-kb-ico' }, kids);
    }

    /** Hero: one status pill + model facts read from GET /kb/status.
     * @param {VgKbStatus | null} status
     */
    function kbStatusPill(status) {
      if (!status) return h('span', { className: 'vg-kb-pill vg-kb-pill-wait' }, t('kb.search.busy'));
      if (!status.enabled) return h('span', { className: 'vg-kb-pill vg-kb-pill-off' }, t('kb.status.disabled'));
      if (!status.probe || !status.probe.reachable) return h('span', { className: 'vg-kb-pill vg-kb-pill-err' }, t('kb.status.offline'));
      if (!status.probe.modelInstalled) return h('span', { className: 'vg-kb-pill vg-kb-pill-err' }, t('kb.status.modelMissing', { model: status.model }));
      if (!status.totals.indexedVideos) return h('span', { className: 'vg-kb-pill vg-kb-pill-wait' }, t('kb.status.noindex'));
      if (status.needsReindex && status.needsReindex.length) return h('span', { className: 'vg-kb-pill vg-kb-pill-wait' }, t('kb.status.partial'));
      return h('span', { className: 'vg-kb-pill vg-kb-pill-ok' }, t('kb.status.ready'));
    }

    /**
     * @param {VgKbStatus | null} status
     */
    function kbStatCards(status) {
      const totals = (status && status.totals) || {};
      const chunks = Number(totals.chunks) || 0;
      const embedded = Number(totals.embedded) || 0;
      const pct = chunks > 0 ? Math.max(0, Math.min(100, Math.round((embedded / chunks) * 100))) : 0;
      /** @type {Array<[string, string, string, string]>} */
      const items = [
        ['videos', 'video', t('kb.stat.videos'), String(totals.videos || 0)],
        ['chunks', 'chunk', t('kb.stat.chunks'), String(totals.chunks || 0)],
        ['embedded', 'spark', t('kb.stat.embedded'), String(totals.embedded || 0)],
        ['dim', 'dim', t('kb.stat.dim'), String((status && status.dim) || 0)],
        ['bytes', 'bytes', t('kb.stat.bytes'), fmtBytes(totals.bytes || 0)],
      ];
      return h(
        'div',
        { className: 'vg-kb-stats' },
        h(
          'div',
          { className: 'vg-kb-stat-grid' },
          items.map(([k, ico, label, value]) =>
            h(
              'div',
              { key: k, className: 'vg-kb-stat' },
              h('span', { className: 'vg-kb-stat-ico' }, kbIcon(ico, 15)),
              h('div', { className: 'vg-kb-stat-body' }, h('div', { className: 'vg-kb-stat-v' }, value), h('div', { className: 'vg-kb-stat-l' }, label))
            )
          )
        ),
        h(
          'div',
          { className: 'vg-kb-cover' },
          h('span', { className: 'vg-kb-cover-label' }, t('kb.cover.label')),
          h(
            'div',
            { className: 'vg-kb-meter', role: 'progressbar', 'aria-valuenow': pct, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': t('kb.cover.label') },
            h('span', { className: 'vg-kb-meter-fill', style: { width: pct + '%' } })
          ),
          h('span', { className: 'vg-kb-cover-pct' }, pct + '%'),
          status && status.needsReindex && status.needsReindex.length
            ? h('span', { className: 'vg-kb-chip vg-kb-chip-warn' }, t('kb.status.reindexNeeded', { n: status.needsReindex.length }))
            : null
        )
      );
    }

    /**
     * @param {VgKbHit} hit
     * @param {number} i
     * @param {(hit: VgKbHitRef) => void} open
     */
    function kbHitCard(hit, i, open) {
      const sem = hit.semantic !== null && hit.semantic !== undefined ? Number(hit.semantic) : null;
      const lex = hit.lexical !== null && hit.lexical !== undefined && Number(hit.lexical) > 0 ? Number(hit.lexical) : null;
      return h(
        'article',
        { key: hit.id + ':' + hit.kind + ':' + hit.start + ':' + i, className: 'vg-kb-hit' },
        h('div', { className: 'vg-kb-hit-rank', 'aria-hidden': 'true' }, String(i + 1).padStart(2, '0')),
        h(
          'div',
          { className: 'vg-kb-hit-body' },
          h(
            'div',
            { className: 'vg-kb-hit-head' },
            h('span', { className: 'vg-kb-kind vg-kb-kind-' + hit.kind }, kbKindLabel(hit.kind)),
            h('button', { type: 'button', className: 'vg-kb-hit-title', onClick: () => open(hit), title: t('kb.result.openTitle') }, hit.title),
            hit.start > 0 || hit.end > 0 ? h('span', { className: 'vg-kb-hit-time' }, kbIcon('clock', 11), clock(hit.start)) : null
          ),
          h('p', { className: 'vg-kb-hit-text' }, hit.text),
          h(
            'div',
            { className: 'vg-kb-hit-foot' },
            sem !== null ? h('span', { className: 'vg-kb-chip vg-kb-chip-sem' }, t('kb.result.semantic', { n: sem.toFixed(3) })) : null,
            lex !== null ? h('span', { className: 'vg-kb-chip vg-kb-chip-lex' }, t('kb.result.lexical', { n: lex.toFixed(2) })) : null,
            sem !== null
              ? h(
                  'span',
                  { className: 'vg-kb-hit-meter', 'aria-hidden': 'true' },
                  h('span', { className: 'vg-kb-hit-meter-fill', style: { width: Math.max(4, Math.round(sem * 100)) + '%' } })
                )
              : null,
            h('button', { type: 'button', className: 'vg-btn vg-btn-sm vg-kb-open', onClick: () => open(hit) }, kbIcon('play', 11), ' ' + t('kb.result.jump'))
          )
        )
      );
    }

    /** Render an answer with its [#n mm:ss] citations turned into clickable chips.
     * @param {string} text
     * @param {VgCitation[]} cites
     * @param {(cite: VgCitation) => void} openCite
     */
    function kbAnswerBody(text, cites, openCite) {
      /**
       * @param {string} line
       */
      const inline = (line) => {
        /** @type {import('react').ReactNode[]} */
        const out = [];
        const re = /\[#\s*(\d+)(?:\s+((?:\d{1,3}:)?\d{1,2}:\d{2}))?\]/g;
        let last = 0;
        let m;
        let k = 0;
        while ((m = re.exec(line))) {
          const from = m.index;
          const raw = m[0];
          const label = Number(m[1]);
          if (from > last) out.push(h(React.Fragment, { key: 't' + k++ }, line.slice(last, from)));
          const cite = cites.find(/** @param {VgCitation} c */ (c) => Number(c.label) === label);
          if (cite)
            out.push(
              h(
                'button',
                { key: 'c' + k++, type: 'button', className: 'vg-kb-cite vg-kb-cite-inline', onClick: () => openCite(cite), title: t('kb.result.openTitle') },
                '#' + cite.label + (cite.t !== undefined ? ' ' + clock(cite.t) : '')
              )
            );
          else out.push(h(React.Fragment, { key: 'x' + k++ }, raw));
          last = re.lastIndex;
        }
        if (last < line.length) out.push(h(React.Fragment, { key: 't' + k++ }, line.slice(last)));
        return out;
      };
      const blocks = String(text || '')
        .split(/\n{2,}/)
        .map((b) => b.trim())
        .filter(Boolean);
      return blocks.map((b, i) => h('p', { key: i, className: 'vg-kb-answer-p' }, inline(b.replace(/\n/g, ' '))));
    }

    /** Filters shared by the KB search and ask panes: platform chips + tag / collection selects.
     * @param {VgKbFilterBarProps} props
     */
    function kbFilterBar(props) {
      const { library, filters, setFilter, disabled } = props;
      const lib = Array.isArray(library) ? library : [];
      const f = filters || { platform: 'all', tag: '', collection: '' };
      const hasGeneric = lib.some((v) => !['bilibili', 'youtube'].includes(v.platform));
      /** @type {Array<[string, string]>} */
      const platforms = [
        ['all', t('library.filter.all')],
        ['bilibili', t('library.filter.bilibili')],
        ['youtube', t('library.filter.youtube')],
      ];
      if (hasGeneric) platforms.push(['generic', t('library.filter.generic')]);
      const tags = [...new Set(lib.flatMap((v) => (Array.isArray(v.tags) ? v.tags : [])))];
      const collections = [...new Set(lib.flatMap((v) => (Array.isArray(v.collections) ? v.collections : [])))];
      const active = (f.platform && f.platform !== 'all') || f.tag || f.collection;
      const clear = () => {
        setFilter('platform', 'all');
        setFilter('tag', '');
        setFilter('collection', '');
      };
      return h(
        'div',
        { className: 'vg-kb-filters', role: 'group', 'aria-label': t('kb.filter.aria') },
        h(
          'div',
          { className: 'vg-kb-seg', role: 'group', 'aria-label': t('kb.filter.platformAria') },
          platforms.map(([k, l]) =>
            h(
              'button',
              {
                key: k,
                type: 'button',
                className: 'vg-kb-filter-btn' + (f.platform === k ? ' on' : ''),
                'aria-pressed': f.platform === k,
                disabled,
                onClick: () => setFilter('platform', k),
              },
              l
            )
          )
        ),
        h(
          'select',
          {
            className: 'vg-input vg-kb-filter-select',
            'aria-label': t('kb.filter.tagAria'),
            value: f.tag,
            disabled,
            onChange: /** @param {VgValueEvent} e */ (e) => setFilter('tag', e.target.value),
          },
          [['', t('kb.filter.allTags')], ...tags.map((x) => [x, '#' + x])].map(([k, l]) => h('option', { key: k, value: k }, l))
        ),
        h(
          'select',
          {
            className: 'vg-input vg-kb-filter-select',
            'aria-label': t('library.collectionFilterAria'),
            value: f.collection,
            disabled,
            onChange: /** @param {VgValueEvent} e */ (e) => setFilter('collection', e.target.value),
          },
          [
            h('option', { key: '', value: '' }, t('library.collection.all')),
            ...groupCollections(collections).flatMap((g) => [
              h(
                'optgroup',
                { key: 'g:' + g.label, label: g.label },
                g.options.map((c) => h('option', { key: c, value: c }, c))
              ),
            ]),
          ]
        ),
        active ? h('button', { type: 'button', className: 'vg-link-btn vg-kb-filter-clear', onClick: clear, disabled }, t('kb.filter.clear')) : null
      );
    }

    /**
     * @param {VgKbAskPaneProps} props
     */
    function kbAskPane(props) {
      const { askQ, setAskQ, askBusy, askRes, askErr, askProgress, askLogs, canCancel, runAsk, cancelAsk, openHit, openSource, library, filters, setFilter } = props;
      const cites = (askRes && askRes.citations) || [];
      const sources = (askRes && askRes.sources) || [];
      const retrieval = askRes && askRes.retrieval;
      const samples = [t('kb.ask.sample1'), t('kb.ask.sample2'), t('kb.ask.sample3')];
      /**
       * @param {VgCitation} c
       */
      const openCite = (c) => openHit({ id: c.id, start: c.t, kind: 'transcript', title: c.title });
      const askSamples = h(
        'div',
        { className: 'vg-kb-samples' },
        h('span', { className: 'vg-kb-samples-label' }, t('kb.ask.sampleTitle')),
        samples.map((s) =>
          h(
            'button',
            {
              key: s,
              type: 'button',
              className: 'vg-kb-sample',
              onClick: () => {
                setAskQ(s);
                runAsk(s);
              },
            },
            s
          )
        )
      );
      return h(
        'div',
        { className: 'vg-kb-pane' },
        h('p', { className: 'vg-kb-pane-desc' }, t('kb.ask.desc')),
        h(
          'div',
          { className: 'vg-kb-searchbox' },
          h(
            'div',
            { className: 'vg-kb-searchwrap' },
            h('span', { className: 'vg-kb-search-ico' }, kbIcon('spark', 17)),
            h('input', {
              className: 'vg-input vg-kb-input',
              type: 'text',
              value: askQ,
              placeholder: t('kb.ask.placeholder'),
              'aria-label': t('kb.ask.aria'),
              disabled: askBusy,
              onChange: /** @param {VgValueEvent} e */ (e) => setAskQ(e.target.value),
              onKeyDown: /** @param {VgKeyEvent} e */ (e) => {
                if (e.key === 'Enter' && !isImeComposing(e)) runAsk();
              },
            })
          ),
          h(
            'button',
            { type: 'button', className: 'vg-btn vg-btn-primary vg-kb-go', onClick: () => runAsk(), disabled: askBusy || !String(askQ || '').trim() },
            askBusy ? t('kb.ask.busy') : t('kb.ask.button')
          )
        ),
        h(kbFilterBar, { library, filters, setFilter, disabled: askBusy }),
        askErr ? h('div', { className: 'vg-banner err', role: 'alert' }, askErr) : null,
        askBusy
          ? h(
              'div',
              { className: 'vg-kb-ask-live' },
              progressBlock(askProgress, t('kb.ask.busy')),
              canCancel
                ? h(
                    'div',
                    { className: 'vg-kb-ask-actions' },
                    h('button', { type: 'button', className: 'vg-btn vg-btn-sm vg-kb-ask-cancel', onClick: cancelAsk }, t('progress.cancel'))
                  )
                : null,
              askLogs.length ? h('div', { className: 'vg-log', role: 'log', 'aria-live': 'polite', 'aria-label': t('progress.logAria') }, askLogs.join('\n')) : null
            )
          : null,
        askRes
          ? h(
              'div',
              { className: 'vg-kb-answer' },
              h(
                'div',
                { className: 'vg-kb-answer-head' },
                h('span', { className: 'vg-kb-answer-badge' }, kbIcon('spark', 13), t('kb.ask.ai')),
                retrieval && retrieval.mode
                  ? h(
                      'span',
                      { className: 'vg-kb-chip' },
                      t('kb.ask.retrieval', { mode: retrieval.mode === 'semantic' ? t('kb.search.mode.semantic') : kbModeLabel(retrieval.mode) })
                    )
                  : null,
                retrieval && retrieval.model ? h('span', { className: 'vg-kb-hint' }, retrieval.model) : null
              ),
              h('div', { className: 'vg-kb-answer-text' }, kbAnswerBody(askRes.text || '', cites, openCite)),
              cites.length
                ? h(
                    'div',
                    { className: 'vg-kb-cites' },
                    h('div', { className: 'vg-kb-cites-title' }, t('kb.ask.cites', { n: cites.length })),
                    cites.map(
                      /** @param {VgCitation} c @param {number} i */ (c, i) =>
                        h(
                          'button',
                          { key: i, type: 'button', className: 'vg-kb-cite', onClick: () => openCite(c) },
                          h('span', { className: 'vg-kb-cite-n' }, '#' + c.label),
                          h('span', { className: 'vg-kb-cite-time' }, '[' + clock(c.t) + ']'),
                          h(
                            'span',
                            { className: 'vg-kb-cite-body' },
                            h('span', { className: 'vg-kb-cite-title' }, c.title || ''),
                            h('span', { className: 'vg-kb-cite-quote' }, String(c.text || '').slice(0, 100))
                          )
                        )
                    )
                  )
                : null,
              sources.length
                ? h(
                    'div',
                    { className: 'vg-kb-sources' },
                    h('div', { className: 'vg-kb-cites-title' }, t('kb.ask.sources', { n: sources.length })),
                    sources.map(
                      /** @param {VgCrossSource} s */ (s) =>
                        h(
                          'div',
                          { key: s.id, className: 'vg-kb-source' },
                          h('span', { className: 'vg-kb-source-n' }, '#' + s.label),
                          h(
                            'div',
                            { className: 'vg-kb-source-body' },
                            h('button', { type: 'button', className: 'vg-kb-hit-title', onClick: () => openSource(s) }, s.title),
                            h(
                              'span',
                              { className: 'vg-kb-hint' },
                              String((s.segments || []).length) +
                                ' ' +
                                t('kb.result.kind.transcript') +
                                (s.score !== undefined && s.score !== null ? ' · ' + t('kb.result.semantic', { n: Number(s.score).toFixed(2) }) : '')
                            )
                          )
                        )
                    )
                  )
                : null
            )
          : askBusy
            ? null
            : h(
                'div',
                { className: 'vg-kb-empty vg-kb-empty-slim' },
                h('span', { className: 'vg-kb-empty-ico' }, kbIcon('spark', 22)),
                h('div', { className: 'vg-kb-hint' }, t('kb.ask.empty')),
                askSamples
              )
      );
    }

    /* ---------------- knowledge base: index/data pane (paths, pipeline, per-video coverage, embedding settings) ---------------- */
    /**
     * @param {VgKbDataPaneProps} props
     */
    function kbDataPane(props) {
      const { status, loadStatus, reindexing, reindexLog, reindexErr, error, progress, logs, cancelReindex, draft, setDraft, saving, msg, saveEmbedding } = props;
      const lastLog = reindexLog || (Array.isArray(logs) && logs.length ? logs[logs.length - 1] : '');
      const paths = /** @type {Partial<VgKbPaths>} */ ((status && status.paths) || {});
      const videos = (status && status.videos) || [];
      const totals = (status && status.totals) || /** @type {VgKbTotals} */ ({});
      /** @type {Array<[string, string | undefined]>} */
      const pathRows = [
        ['kb.data.pathRoot', paths.dataRoot],
        ['kb.data.pathLibrary', paths.library],
        ['kb.data.pathEmbed', paths.embeddings],
        ['kb.data.pathSearch', paths.searchIndex],
      ];
      const pipeline = [t('kb.data.pipeline1'), t('kb.data.pipeline2'), t('kb.data.pipeline3'), t('kb.data.pipeline4')];
      const covered = videos.filter(/** @param {VgKbVideo} v */ (v) => v.indexed).length;
      return h(
        'div',
        { className: 'vg-kb-pane' },
        reindexErr ? h('div', { className: 'vg-banner err', role: 'alert' }, reindexErr) : error ? h('div', { className: 'vg-banner err', role: 'alert' }, error) : null,
        reindexing && progress ? progressBlock(progress, t('kb.reindexing')) : null,
        reindexing && cancelReindex
          ? h(
              'div',
              { className: 'vg-row', style: { marginBottom: 8 } },
              h('button', { type: 'button', className: 'vg-btn vg-btn-sm vg-kb-reindex-cancel', onClick: cancelReindex }, t('progress.cancel'))
            )
          : null,
        lastLog ? h('div', { className: 'vg-banner', role: 'status' }, lastLog) : null,
        reindexing && Array.isArray(logs) && logs.length
          ? h('div', { className: 'vg-log', role: 'log', 'aria-live': 'polite', 'aria-label': t('progress.logAria') }, logs.join('\n'))
          : null,
        h(
          'section',
          { className: 'vg-kb-card' },
          h(
            'div',
            { className: 'vg-kb-card-head' },
            h('h3', { className: 'vg-kb-card-title' }, kbIcon('bytes', 16), t('kb.data.storageTitle')),
            h('span', { className: 'vg-kb-hint' }, t('kb.data.pathHint'))
          ),
          h('p', { className: 'vg-kb-hint' }, t('kb.data.storageDesc')),
          h(
            'dl',
            { className: 'vg-kb-paths' },
            pathRows.map(([lk, v]) =>
              h(
                'div',
                { key: lk, className: 'vg-kb-path-row' },
                h('dt', { className: 'vg-kb-path-label' }, t(lk)),
                h('dd', { className: 'vg-kb-path-value' }, h('code', null, v || '—'))
              )
            )
          )
        ),
        h(
          'section',
          { className: 'vg-kb-card' },
          h('h3', { className: 'vg-kb-card-title' }, kbIcon('spark', 16), t('kb.data.pipelineTitle')),
          h(
            'ol',
            { className: 'vg-kb-pipeline' },
            pipeline.map((s, i) => h('li', { key: i }, h('span', { className: 'vg-kb-step-n' }, String(i + 1)), h('span', null, s)))
          ),
          !((totals.chunks || 0) > 0) && status ? h('div', { className: 'vg-kb-hint vg-kb-hint-block' }, t('kb.data.indexEmpty')) : null
        ),
        h(
          'section',
          { className: 'vg-kb-card' },
          h(
            'div',
            { className: 'vg-kb-card-head' },
            h('h3', { className: 'vg-kb-card-title' }, kbIcon('video', 16), t('kb.data.videoTitle')),
            h(
              'div',
              { className: 'vg-kb-samples' },
              h('span', { className: 'vg-kb-chip vg-kb-chip-sem' }, t('kb.stat.embedded') + ' ' + (totals.embedded || 0) + ' / ' + (totals.chunks || 0)),
              h(
                'button',
                { type: 'button', className: 'vg-btn vg-btn-sm', onClick: () => loadStatus && loadStatus(), disabled: reindexing },
                reindexing ? t('kb.reindexing') : t('kb.refresh')
              )
            )
          ),
          videos.length
            ? h(
                'div',
                { className: 'vg-kb-table-wrap' },
                h(
                  'table',
                  { className: 'vg-kb-table' },
                  h(
                    'thead',
                    null,
                    h(
                      'tr',
                      null,
                      h('th', null, t('kb.data.colVideo')),
                      h('th', null, t('kb.data.colChunks')),
                      h('th', null, t('kb.data.colEmbedded')),
                      h('th', null, t('kb.data.colDim')),
                      h('th', null, t('kb.data.colModel')),
                      h('th', null, t('kb.data.colUpdated'))
                    )
                  ),
                  h(
                    'tbody',
                    null,
                    videos.map(
                      /** @param {VgKbVideo} v */ (v) =>
                        h(
                          'tr',
                          { key: v.id, className: v.indexed ? '' : 'vg-kb-row-warn' },
                          h(
                            'td',
                            { className: 'vg-kb-td-title' },
                            v.title || v.id,
                            v.indexed ? null : h('span', { className: 'vg-kb-chip vg-kb-chip-warn' }, t('kb.data.needReindex'))
                          ),
                          h('td', null, String(v.chunks || 0)),
                          h('td', null, String(v.embedded || 0)),
                          h('td', null, String(v.dim || 0)),
                          h('td', { className: 'vg-kb-td-model' }, v.model || '—'),
                          h('td', { className: 'vg-kb-td-model' }, v.updatedAt ? String(v.updatedAt).slice(0, 16).replace('T', ' ') : '—')
                        )
                    )
                  )
                )
              )
            : h('div', { className: 'vg-kb-hint' }, t('kb.data.noVideos')),
          covered
            ? h(
                'div',
                { className: 'vg-kb-hint' },
                covered + ' / ' + videos.length + ' ' + t('kb.stat.videos') + ' · ' + t('kb.cover.label') + ' ' + Math.round((covered / videos.length) * 100) + '%'
              )
            : null
        ),
        h(
          'section',
          { className: 'vg-kb-card' },
          h('h3', { className: 'vg-kb-card-title' }, kbIcon('dim', 16), t('kb.data.settingsTitle')),
          h(
            'div',
            { className: 'vg-kb-form' },
            h(
              'label',
              { className: 'vg-kb-field' },
              h('span', { className: 'vg-kb-field-label' }, t('kb.data.provider')),
              h(
                'select',
                {
                  className: 'vg-input',
                  value: draft.embeddingProvider,
                  onChange: /** @param {VgValueEvent} e */ (e) => setDraft((p) => /** @type {VgEmbeddingDraft} */ ({ ...p, embeddingProvider: e.target.value })),
                },
                h('option', { value: 'ollama' }, t('kb.data.providerOllama')),
                h('option', { value: 'off' }, t('kb.data.providerOff'))
              )
            ),
            h(
              'label',
              { className: 'vg-kb-field' },
              h('span', { className: 'vg-kb-field-label' }, t('kb.data.baseUrl')),
              h('input', {
                className: 'vg-input',
                type: 'url',
                value: draft.embeddingBaseUrl,
                placeholder: 'http://127.0.0.1:11434',
                onChange: /** @param {VgValueEvent} e */ (e) => setDraft((p) => /** @type {VgEmbeddingDraft} */ ({ ...p, embeddingBaseUrl: e.target.value })),
              })
            ),
            h(
              'label',
              { className: 'vg-kb-field' },
              h('span', { className: 'vg-kb-field-label' }, t('kb.data.model')),
              h('input', {
                className: 'vg-input',
                type: 'text',
                value: draft.embeddingModel,
                placeholder: 'qwen3-embedding:0.6b',
                onChange: /** @param {VgValueEvent} e */ (e) => setDraft((p) => /** @type {VgEmbeddingDraft} */ ({ ...p, embeddingModel: e.target.value })),
              })
            ),
            h('div', { className: 'vg-kb-hint' }, t('kb.data.modelHint')),
            h(
              'div',
              { className: 'vg-row' },
              h('button', { type: 'button', className: 'vg-btn vg-btn-primary', onClick: saveEmbedding, disabled: saving }, saving ? t('kb.search.busy') : t('kb.data.save')),
              msg ? h('span', { className: 'vg-kb-hint', role: 'status' }, msg) : null
            )
          )
        )
      );
    }

    /* ---------------- settings chrome: tab bar, heading, account status card ---------------- */
    /**
     * @param {string} k
     * @param {VgSettingsTabSubProps} props
     */
    function settingsTabSub(k, props) {
      const { account, settings, status, storage } = props;
      const acc = status?.account;
      if (k === 'bili') return acc?.bilibili?.loggedIn ? t('settings.sub.loggedIn') : t('settings.sub.loggedOut');
      if (k === 'youtube') {
        const c = account?.youtube?.cookies;
        return c?.configured ? t('settings.sub.configured') : t('settings.sub.notConfigured');
      }
      if (k === 'transcribe') return t('settings.sub.transcribe', { model: settings.asrModel || 'small' });
      if (k === 'storage') return storage ? fmtBytes(storage.totalBytes) : '—';
      return '';
    }

    /**
     * @param {VgSettingsTabBarProps} props
     */
    function settingsTabBar(props) {
      const { settingsTab, status, account, storage, settings, loadAccount, loadStorage, setSettingsTab, setSettingsMsg } = props;
      /**
       * @param {string} k
       */
      function switchSettingsTab(k) {
        setSettingsTab(k);
        setSettingsMsg('');
        if (k === 'bili' || k === 'youtube') loadAccount();
        if (k === 'storage') loadStorage();
      }
      const keys = SETTINGS_TABS.map(([k]) => k);
      return h(
        'div',
        { className: 'vg-subtabs', role: 'tablist', 'aria-label': t('settings.tablistAria') },
        SETTINGS_TABS.map(([k, lk]) =>
          h(
            'button',
            tabButtonProps('settings', k, settingsTab === k, keys, switchSettingsTab, {
              key: k,
              className: 'vg-subtab' + (settingsTab === k ? ' on' : ''),
            }),
            h('span', null, t(lk)),
            h('span', { className: 'vg-subtab-sub' }, ' · ' + settingsTabSub(k, { account, settings, status, storage }))
          )
        )
      );
    }

    function settingsHead() {
      return h('div', { className: 'vg-sec-head' }, h('h2', { className: 'vg-sec-title' }, t('settings.title')), h('div', { className: 'vg-muted' }, t('settings.subtitle')));
    }

    /**
     * @param {VgAccountCardProps} props
     */
    function accountCard(props) {
      const { kind, account, loadAccount } = props;
      const acc = account?.[kind];
      let on = false,
        title = '',
        sub = '';
      if (kind === 'bilibili') {
        on = Boolean(acc && acc.loggedIn);
        title =
          on && acc
            ? t('account.bili.loggedIn', { name: acc.uname || t('account.uid', { id: acc.mid }), level: acc.level != null ? ' · Lv' + acc.level : '' })
            : t('account.bili.loggedOut');
        sub = on ? t('account.bili.subOn') : t('account.bili.subOff');
      } else {
        on = Boolean(acc && acc.cookies && acc.cookies.configured);
        title = on ? t('account.yt.titleOn') : t('account.yt.titleOff');
        sub = on && acc && acc.cookies ? t('account.yt.subOn', { size: fmtBytes(acc.cookies.bytes) }) : t('account.yt.subOff');
      }
      return h(
        'div',
        { className: 'vg-status-card' + (on ? ' ok' : '') },
        h('span', { className: 'vg-dot', 'aria-hidden': 'true' }),
        h(
          'div',
          { style: { flex: 1, minWidth: 0 } },
          h('div', { className: 'vg-status-title' }, title),
          h('div', { className: 'vg-muted', style: { lineHeight: 1.6, marginTop: 2 } }, sub)
        ),
        h('button', { type: 'button', className: 'vg-btn vg-btn-sm', onClick: loadAccount }, t('account.refresh'))
      );
    }

    /**
     * @param {VgSettingsViewProps} props
     */
    function settingsBili(props) {
      const { account, loadAccount, qr, qrMsg, qrLeft, settings, settingsMsg, setSettings, openBiliQr, closeBiliQr, ownBiliSave, biliLogout } = props;
      const acc = account?.bilibili;
      const loggedIn = Boolean(acc && acc.loggedIn);
      // Focus management for the QR login dialog: move focus into the dialog when
      // it opens, keep Tab inside it, and restore focus to the trigger button
      // when it closes. The effect runs after every render (the client test
      // harness only supports useState/useEffect/useRef/useCallback), so guard
      // with a ref and tolerate missing DOM nodes.
      const qrBoxRef = useRef(/** @type {HTMLElement | null} */ (null));
      const qrTriggerRef = useRef(/** @type {HTMLButtonElement | null} */ (null));
      const qrWasOpenRef = useRef(false);
      useEffect(() => {
        if (qr) {
          if (!qrWasOpenRef.current) {
            qrWasOpenRef.current = true;
            const box = qrBoxRef.current;
            if (box && typeof box.focus === 'function') {
              try {
                box.focus();
              } catch (e) {}
            }
          }
        } else if (qrWasOpenRef.current) {
          qrWasOpenRef.current = false;
          const trigger = qrTriggerRef.current;
          if (trigger && typeof trigger.focus === 'function' && trigger.isConnected !== false) {
            try {
              trigger.focus();
            } catch (e) {}
          }
        }
      });
      return h(
        'div',
        { className: 'vg-settings-pane' },
        h(accountCard, { kind: 'bilibili', account, loadAccount }),
        h(
          'div',
          { className: 'vg-row', style: { marginTop: 12 } },
          h('button', { type: 'button', className: 'vg-btn vg-btn-primary', ref: qrTriggerRef, onClick: openBiliQr }, qr ? t('bili.refreshQr') : t('bili.qrLogin')),
          qr ? h('button', { type: 'button', className: 'vg-btn', onClick: closeBiliQr }, t('bili.closeQr')) : null,
          loggedIn || settings.hasCookie ? h('button', { type: 'button', className: 'vg-btn', onClick: biliLogout }, loggedIn ? t('bili.logout') : t('bili.clearStaleLogin')) : null
        ),
        qr
          ? h(
              'div',
              {
                className: 'vg-qr-box',
                role: 'dialog',
                'aria-modal': 'true',
                'aria-label': t('bili.qrDialogAria'),
                tabIndex: -1,
                ref: qrBoxRef,
                onKeyDown: /** @param {VgKeyEvent} ev */ (ev) => {
                  if (ev.key === 'Escape') {
                    dialogPrevent(ev);
                    closeBiliQr();
                    return;
                  }
                  trapDialogTab(ev && ev.currentTarget ? ev.currentTarget : qrBoxRef.current, ev);
                },
              },
              qr.dataUrl
                ? h('img', { className: 'vg-qr-img', src: qr.dataUrl, alt: t('bili.qrAlt'), width: 200, height: 200 })
                : qr.url
                  ? h('div', { className: 'vg-hint' }, t('bili.qrUrlFallback') + qr.url)
                  : null,
              h(
                'div',
                { style: { flex: 1, minWidth: 180 } },
                h('div', { style: { fontWeight: 600, marginBottom: 6 } }, t('bili.qrScanTitle')),
                h('div', { className: 'vg-hint', 'aria-live': 'polite' }, qrMsg || t('bili.qrValidHint')),
                qrLeft > 0 ? h('div', { className: 'vg-hint' }, t('bili.qrRemaining', { m: Math.floor(qrLeft / 60), s: qrLeft % 60 })) : null,
                h('div', { className: 'vg-hint' }, t('bili.qrPrivacyHint')),
                h(
                  'div',
                  { className: 'vg-row', style: { marginTop: 8 } },
                  h('button', { type: 'button', className: 'vg-btn vg-btn-sm', onClick: closeBiliQr }, t('bili.closeQrWindow'))
                )
              )
            )
          : qrMsg
            ? h('div', { className: 'vg-hint', style: { margin: '8px 0' }, 'aria-live': 'polite' }, qrMsg)
            : null,
        h('div', { className: 'vg-sep' }),
        h(
          'details',
          { className: 'vg-details' },
          h('summary', null, t('bili.sessdataSummary')),
          h(
            'div',
            { className: 'vg-field', style: { marginTop: 8 } },
            h('label', { htmlFor: 'vg-bili-cookie' }, t('bili.sessdataLabel')),
            h('input', {
              id: 'vg-bili-cookie',
              type: 'password',
              autoComplete: 'off',
              spellCheck: false,
              className: 'vg-input',
              placeholder: settings.hasCookie ? t('bili.sessdataPlaceholderSaved') : t('bili.sessdataPlaceholderEmpty'),
              value: settings.cookie,
              onChange: /** @param {VgValueEvent} e */ (e) => setSettings((s) => ({ ...s, cookie: e.target.value })),
            }),
            h('div', { className: 'vg-hint' }, t('bili.sessdataHow'))
          )
        ),
        h(
          'div',
          { className: 'vg-row' },
          h('button', { type: 'button', className: 'vg-btn vg-btn-primary', onClick: ownBiliSave }, t('bili.saveSettings')),
          settingsMsg ? h('span', { className: 'vg-muted', role: 'status' }, settingsMsg) : null
        )
      );
    }

    /**
     * @param {VgSettingsViewProps} props
     */
    function settingsYoutube(props) {
      const {
        status,
        settings,
        settingsMsg,
        setSettings,
        account,
        loadAccount,
        authedYt,
        ytFileRef,
        ytCookieText,
        setYtCookieText,
        ytTestBusy,
        ytTestMsg,
        testYoutube,
        saveYtCookieText,
        onPickYtCookieFile,
        clearYtCookies,
        ownYoutubeSave,
      } = props;
      const envYt = status?.env?.youtube || /** @type {VgYtEnv} */ ({});
      const loginOn = Boolean(props.ytLogin && props.ytLogin.active);
      const loginWaiting = loginOn && props.ytLogin ? !props.ytLogin.loggedIn : false;
      const [psHost, setPsHost] = useState('');
      const [psProxy, setPsProxy] = useState('');
      const [psHeight, setPsHeight] = useState(720);
      const ps = settings.perSite || {};
      const addPerSite = () => {
        const host = psHost.trim().toLowerCase();
        if (!host) return;
        setSettings((s) => ({ ...s, perSite: { ...(s.perSite || {}), [host]: { proxy: psProxy.trim() || undefined, maxHeight: Number(psHeight) || 720 } } }));
        setPsHost('');
        setPsProxy('');
        setPsHeight(720);
      };
      /** @param {string} host */
      const delPerSite = (host) =>
        setSettings((s) => {
          const next = { ...(s.perSite || {}) };
          delete next[host];
          return { ...s, perSite: next };
        });
      const perSiteEditor = h(
        'div',
        { className: 'vg-field', id: 'vg-yt-persite' },
        h('div', { className: 'vg-field-label' }, t('yt.perSiteTitle')),
        h('div', { className: 'vg-hint' }, t('yt.perSiteHint')),
        Object.entries(ps).map(([host, cfg]) =>
          h(
            'div',
            { key: host, className: 'vg-row' },
            h('code', null, host),
            h('span', { className: 'vg-muted' }, (cfg.proxy || t('yt.perSiteProxyInherit')) + ' · ' + (cfg.maxHeight || 720) + 'p'),
            h('button', { type: 'button', className: 'vg-btn vg-btn-sm', onClick: () => delPerSite(host) }, t('common.delete'))
          )
        ),
        h(
          'div',
          { className: 'vg-row' },
          h('input', {
            className: 'vg-input',
            'aria-label': t('yt.perSiteHost'),
            placeholder: 'vimeo.com',
            value: psHost,
            onChange: /** @param {VgValueEvent} e */ (e) => setPsHost(e.target.value),
          }),
          h('input', {
            className: 'vg-input',
            'aria-label': t('yt.perSiteProxy'),
            placeholder: t('yt.genericProxyPlaceholder'),
            value: psProxy,
            onChange: /** @param {VgValueEvent} e */ (e) => setPsProxy(e.target.value),
          }),
          h(
            'select',
            { className: 'vg-input', 'aria-label': t('yt.perSiteHeight'), value: psHeight, onChange: /** @param {VgValueEvent} e */ (e) => setPsHeight(Number(e.target.value)) },
            [360, 480, 720, 1080].map((hg) => h('option', { key: hg, value: hg }, hg + 'p'))
          ),
          h('button', { type: 'button', className: 'vg-btn vg-btn-sm', onClick: addPerSite }, t('yt.perSiteAdd'))
        )
      );

      return h(
        'div',
        { className: 'vg-settings-pane' },
        h(accountCard, { kind: 'youtube', account, loadAccount }),
        h(
          'div',
          { className: 'vg-yt-chrome', role: 'region', 'aria-label': t('yt.chromeLogin') },
          h(
            'div',
            { className: 'vg-yt-chrome-head' },
            h('strong', null, '🔐 ' + t('yt.chromeLogin')),
            loginOn ? h('span', { className: 'vg-badge' }, t('yt.chromeLoginWaiting')) : null
          ),
          h('p', { className: 'vg-hint', style: { margin: '4px 0 8px' } }, t('yt.chromeLoginHint')),
          h(
            'div',
            { className: 'vg-row' },
            loginOn
              ? h('button', { type: 'button', className: 'vg-btn', onClick: props.cancelChromeLogin }, t('yt.chromeLoginCancel'))
              : h(
                  'button',
                  { type: 'button', className: 'vg-btn vg-btn-primary', onClick: props.startChromeLogin, disabled: Boolean(props.ytLoginBusy) },
                  props.ytLoginBusy ? t('yt.chromeLoginOpening') : '🔐 ' + t('yt.chromeLogin')
                ),
            loginWaiting ? null : h('span', { className: 'vg-hint' }, t('yt.freeHint'))
          ),
          props.ytLoginMsg ? h('div', { className: 'vg-muted', role: 'status', style: { marginTop: 6 } }, props.ytLoginMsg) : null
        ),
        h('div', { className: 'vg-sep' }),
        h('div', { className: 'vg-hint', style: { margin: '8px 0 0', lineHeight: 1.7 } }, t('yt.freeHint')),
        h(
          'div',
          { className: 'vg-field' },
          h('label', { htmlFor: 'vg-yt-browser' }, t('yt.browserLabel')),
          h(
            'div',
            { className: 'vg-row' },
            h(
              'select',
              {
                id: 'vg-yt-browser',
                className: 'vg-input',
                value: settings.youtubeBrowser || '',
                onChange: /** @param {VgValueEvent} e */ (e) => setSettings((s) => ({ ...s, youtubeBrowser: e.target.value })),
              },
              [
                ['', t('yt.browserNone')],
                ['chrome', 'Chrome'],
                ['edge', 'Edge'],
                ['firefox', 'Firefox'],
                ['brave', 'Brave'],
                ['chromium', 'Chromium'],
                ['opera', 'Opera'],
                ['vivaldi', 'Vivaldi'],
              ].map(([k, l]) => h('option', { key: k, value: k }, l))
            ),
            h(
              'button',
              { type: 'button', className: 'vg-btn', onClick: testYoutube, disabled: ytTestBusy },
              ytTestBusy ? t('yt.testing') : settings.youtubeBrowser ? t('yt.browserTestBtn') : t('yt.testBtn')
            )
          ),
          h('div', { className: 'vg-hint' }, t('yt.browserHint')),
          ytTestMsg ? h('div', { className: 'vg-muted', role: 'status' }, ytTestMsg) : null
        ),
        h('div', { className: 'vg-hint', style: { margin: '8px 0 0', lineHeight: 1.7 } }, t('yt.whyNoQr')),
        h(
          'div',
          { className: 'vg-field', role: 'group', 'aria-labelledby': 'vg-yt-method1' },
          h('div', { className: 'vg-field-label', id: 'vg-yt-method1' }, t('yt.method1')),
          h(
            'div',
            { className: 'vg-row' },
            h(
              'button',
              {
                type: 'button',
                className: 'vg-btn',
                onClick: () => {
                  if (ytFileRef.current) ytFileRef.current.click();
                },
              },
              t('yt.chooseFile')
            ),
            h('input', {
              ref: ytFileRef,
              type: 'file',
              accept: '.txt,text/plain',
              style: { display: 'none' },
              'aria-label': t('yt.chooseFile'),
              onChange: onPickYtCookieFile,
            }),
            h('span', { className: 'vg-hint' }, t('yt.fileHint'))
          ),
          h('div', { className: 'vg-hint' }, t('yt.exportHow'))
        ),
        h(
          'div',
          { className: 'vg-field' },
          h('label', { htmlFor: 'vg-yt-cookie-text' }, t('yt.method2')),
          h('textarea', {
            id: 'vg-yt-cookie-text',
            className: 'vg-textarea',
            rows: 4,
            placeholder: '# Netscape HTTP Cookie File ...',
            value: ytCookieText,
            onChange: /** @param {VgValueEvent} e */ (e) => setYtCookieText(e.target.value),
          }),
          h(
            'div',
            { className: 'vg-row' },
            h('button', { type: 'button', className: 'vg-btn', disabled: !ytCookieText.trim(), onClick: saveYtCookieText }, t('yt.savePasted')),
            authedYt ? h('button', { type: 'button', className: 'vg-btn', onClick: clearYtCookies }, t('yt.clearCookies')) : null
          )
        ),
        h('div', { className: 'vg-sep' }),
        h(
          'div',
          { className: 'vg-field' },
          h('label', { htmlFor: 'vg-yt-proxy' }, t('yt.proxyLabel')),
          h('input', {
            id: 'vg-yt-proxy',
            className: 'vg-input',
            placeholder: t('yt.proxyPlaceholder'),
            value: settings.youtubeProxy || '',
            onChange: /** @param {VgValueEvent} e */ (e) => setSettings((s) => ({ ...s, youtubeProxy: e.target.value })),
          }),
          h('div', { className: 'vg-hint' }, envYt.proxy ? t(envYt.proxyConfigured ? 'yt.proxyCurrentManual' : 'yt.proxyCurrentAuto', { proxy: envYt.proxy }) : t('yt.proxyNone'))
        ),
        h(
          'div',
          { className: 'vg-field' },
          h('div', { className: 'vg-field-label', id: 'vg-yt-quality-label' }, t('yt.qualityLabel')),
          h(
            'div',
            { className: 'vg-seg', role: 'group', 'aria-labelledby': 'vg-yt-quality-label' },
            [360, 480, 720, 1080].map((hgt) =>
              h(
                'button',
                {
                  key: hgt,
                  type: 'button',
                  className: 'vg-seg-btn' + ((settings.youtubeMaxHeight || 720) === hgt ? ' on' : ''),
                  'aria-pressed': (settings.youtubeMaxHeight || 720) === hgt,
                  onClick: () => setSettings((s) => ({ ...s, youtubeMaxHeight: hgt })),
                },
                hgt + 'p'
              )
            )
          )
        ),
        h(
          'div',
          { className: 'vg-sep' },
          // Other yt-dlp sites (generic adapter): own proxy and max height, falling
          // back to YouTube's values when left empty/default.
          h(
            'div',
            { className: 'vg-field' },
            h('h3', { style: { fontSize: 13, margin: '0 0 4px' } }, t('yt.genericTitle')),
            h('div', { className: 'vg-hint', style: { marginBottom: 4 } }, t('yt.genericHint'))
          ),
          h(
            'div',
            { className: 'vg-field' },
            h('label', { htmlFor: 'vg-generic-proxy' }, t('yt.genericProxyLabel')),
            h('input', {
              id: 'vg-generic-proxy',
              className: 'vg-input',
              placeholder: t('yt.genericProxyPlaceholder'),
              value: settings.genericProxy || '',
              onChange: /** @param {VgValueEvent} e */ (e) => setSettings((s) => ({ ...s, genericProxy: e.target.value })),
            }),
            h('div', { className: 'vg-hint' }, t('yt.genericProxyHint'))
          ),
          h(
            'div',
            { className: 'vg-field' },
            h('label', { htmlFor: 'vg-generic-maxheight' }, t('yt.genericQualityLabel')),
            h(
              'select',
              {
                id: 'vg-generic-maxheight',
                className: 'vg-input',
                value: settings.genericMaxHeight || 720,
                onChange: /** @param {VgValueEvent} e */ (e) => setSettings((s) => ({ ...s, genericMaxHeight: Number(e.target.value) })),
              },
              [360, 480, 720, 1080].map((hgt) => h('option', { key: hgt, value: hgt }, hgt + 'p'))
            )
          ),
          perSiteEditor,
          h(
            'div',
            { className: 'vg-row' },
            h('button', { type: 'button', className: 'vg-btn vg-btn-primary', onClick: ownYoutubeSave }, t('yt.saveSettings')),
            settingsMsg ? h('span', { className: 'vg-muted', role: 'status' }, settingsMsg) : null
          )
        )
      );
    }

    /**
     * @param {VgSettingsViewProps} props
     */
    function settingsTranscribe(props) {
      const { status, settings, settingsMsg, setSettings, ownTranscribeSave } = props;
      const m = status?.model;
      // tiny/base/small/medium/large-v3 match the host allow-list; keep an unknown
      // persisted value visible (and pressed) instead of hiding the current setting.
      const models = ['tiny', 'base', 'small', 'medium', 'large-v3'];
      if (settings.asrModel && !models.includes(settings.asrModel)) models.push(settings.asrModel);
      return h(
        'div',
        { className: 'vg-settings-pane' },
        h('div', { className: 'vg-hint' }, t('tr.scopeHint')),
        h(
          'div',
          { className: 'vg-field' },
          h('div', { className: 'vg-field-label', id: 'vg-tr-model-label' }, t('tr.modelLabel')),
          h(
            'div',
            { className: 'vg-seg', role: 'group', 'aria-labelledby': 'vg-tr-model-label' },
            models.map((mm) =>
              h(
                'button',
                {
                  key: mm,
                  type: 'button',
                  className: 'vg-seg-btn' + (settings.asrModel === mm ? ' on' : ''),
                  'aria-pressed': settings.asrModel === mm,
                  onClick: () => setSettings((s) => ({ ...s, asrModel: mm })),
                },
                mm
              )
            )
          ),
          h('div', { className: 'vg-hint' }, t('tr.modelHint'))
        ),
        h(
          'div',
          { className: 'vg-field' },
          h('div', { className: 'vg-field-label', id: 'vg-tr-lang-label' }, t('tr.langLabel')),
          h(
            'div',
            { className: 'vg-seg', role: 'group', 'aria-labelledby': 'vg-tr-lang-label' },
            /** @type {Array<[string, string]>} */
            ([
              ['zh', t('tr.lang.zh')],
              ['en', t('tr.lang.en')],
              ['auto', t('tr.lang.auto')],
            ]).map(([v, l]) =>
              h(
                'button',
                {
                  key: v,
                  type: 'button',
                  className: 'vg-seg-btn' + (settings.language === v ? ' on' : ''),
                  'aria-pressed': settings.language === v,
                  onClick: () => setSettings((s) => ({ ...s, language: v })),
                },
                l
              )
            )
          ),
          h('div', { className: 'vg-hint' }, t('tr.langHint'))
        ),
        h(
          'div',
          { className: 'vg-field' },
          h('div', { className: 'vg-field-label', id: 'vg-tr-media-label' }, t('tr.mediaLabel')),
          h(
            'div',
            { className: 'vg-seg', role: 'group', 'aria-labelledby': 'vg-tr-media-label' },
            /** @type {Array<[boolean, string]>} */
            ([
              [true, t('tr.keepBoth')],
              [false, t('tr.audioOnly')],
            ]).map(([v, l]) =>
              h(
                'button',
                {
                  key: String(v),
                  type: 'button',
                  className: 'vg-seg-btn' + (settings.keepMedia === v ? ' on' : ''),
                  'aria-pressed': settings.keepMedia === v,
                  onClick: () => setSettings((s) => ({ ...s, keepMedia: v })),
                },
                l
              )
            )
          ),
          h('div', { className: 'vg-hint' }, t('tr.mediaHint'))
        ),
        h(
          'div',
          { className: 'vg-card' },
          h('div', { style: { fontWeight: 600, marginBottom: 4 } }, t('tr.currentModel')),
          h('div', { className: 'vg-muted' }, m ? t('tr.modelProvider', { provider: m.provider, model: m.model }) : t('tr.modelNone')),
          h('div', { className: 'vg-hint' }, t('tr.modelHint2'))
        ),
        h(
          'div',
          { className: 'vg-row' },
          h('button', { type: 'button', className: 'vg-btn vg-btn-primary', onClick: ownTranscribeSave }, t('tr.save')),
          settingsMsg ? h('span', { className: 'vg-muted', role: 'status' }, settingsMsg) : null
        )
      );
    }

    /**
     * @param {VgSettingsViewProps} props
     */
    function settingsStorage(props) {
      const {
        status,
        storage,
        storageMsg,
        loadStatus,
        loadStorage,
        setStorageMsg,
        cleanStorage,
        openFolder,
        copyPath,
        importDir,
        importOverwrite,
        importMerge,
        importBusy,
        setImportDir,
        setImportOverwrite,
        setImportMerge,
        importKnowledgePack,
      } = props;
      const st = storage;
      const env = /** @type {VgEnv} */ (status?.env || {});
      return h(
        'div',
        { className: 'vg-settings-pane' },
        h(
          'div',
          { className: 'vg-field' },
          h('div', { className: 'vg-field-label', id: 'vg-st-datadir-label' }, t('st.dataDir')),
          h('div', { className: 'vg-kv' }, h('code', { className: 'vg-path' }, (st && st.dataRoot) || env.dataRoot || '~/.dsh/vidglean')),
          h('div', { className: 'vg-hint' }, t('st.dataDirHint'))
        ),
        h(
          'div',
          { className: 'vg-row' },
          h('button', { type: 'button', className: 'vg-btn', onClick: () => openFolder('dataRoot') }, t('st.openDataDir')),
          h('button', { type: 'button', className: 'vg-btn', onClick: () => openFolder('library') }, t('st.openLibraryDir')),
          h('button', { type: 'button', className: 'vg-btn', onClick: () => copyPath(st && st.dataRoot) }, t('st.copyPath')),
          h('button', { type: 'button', className: 'vg-btn', onClick: loadStorage }, t('st.refreshStats')),
          h(
            'button',
            {
              type: 'button',
              className: 'vg-btn',
              onClick: () => {
                loadStatus({ fresh: true });
                loadStorage();
                setStorageMsg(t('st.rechecked'));
              },
            },
            t('st.recheck')
          ),
          h('button', { type: 'button', className: 'vg-btn', onClick: cleanStorage }, t('st.clean')),
          storageMsg ? h('span', { className: 'vg-muted', role: 'status' }, storageMsg) : null
        ),
        st
          ? h(
              'div',
              { className: 'vg-card' },
              h('div', { style: { fontWeight: 600, marginBottom: 6 } }, t('st.usageTitle', { size: fmtBytes(st.totalBytes) })),
              ['library', 'models', 'venv', 'exports', 'bin'].map((k) => {
                if (!st.parts || !st.parts[k]) return null;
                return h(
                  'div',
                  { key: k, className: 'vg-storage-row' },
                  h(
                    'span',
                    { className: 'vg-storage-name' },
                    { library: t('st.part.library'), models: t('st.part.models'), venv: t('st.part.venv'), exports: t('st.part.exports'), bin: t('st.part.bin') }[k] || k
                  ),
                  h('span', { className: 'vg-muted' }, t('st.partFiles', { files: st.parts[k].files, size: fmtBytes(st.parts[k].bytes) }))
                );
              }),
              h(
                'div',
                { className: 'vg-hint', style: { marginTop: 6 } },
                t('st.librarySummary', {
                  count: st.libraryCount || 0,
                  file: st.settingsFile || '',
                  state: st.settingsExists ? t('st.settingsExists', { size: fmtBytes(st.settingsBytes) }) : t('st.settingsMissing'),
                })
              )
            )
          : h('div', { className: 'vg-muted' }, t('st.loading')),
        h(
          'div',
          { className: 'vg-card' },
          h('div', { style: { fontWeight: 600, marginBottom: 4 } }, t('st.layoutTitle')),
          h(
            'div',
            { className: 'vg-mono-lines' },
            h('div', null, t('st.layout.root')),
            h('div', null, t('st.layout.library')),
            h('div', null, t('st.layout.creds')),
            h('div', null, t('st.layout.models')),
            h('div', null, t('st.layout.bin')),
            h('div', null, t('st.layout.venv')),
            h('div', null, t('st.layout.exports')),
            h('div', { className: 'vg-hint' }, t('st.layout.hint'))
          )
        ),
        h('div', { className: 'vg-sep' }),
        h(
          'div',
          { className: 'vg-card' },
          h('div', { style: { fontWeight: 600, marginBottom: 4 } }, t('st.importPackTitle')),
          h('div', { className: 'vg-hint', style: { marginBottom: 6 } }, t('st.importPackHint')),
          h(
            'div',
            { className: 'vg-row' },
            h('input', {
              className: 'vg-input',
              type: 'text',
              placeholder: t('st.importPackPlaceholder'),
              'aria-label': t('st.importPackAria'),
              value: importDir || '',
              onChange: /** @param {VgValueEvent} e */ (e) => setImportDir(e.target.value),
              onKeyDown: /** @param {VgKeyEvent} e */ (e) => {
                if (e.key === 'Enter' && !importBusy && !isImeComposing(e)) importKnowledgePack();
              },
              disabled: Boolean(importBusy),
            }),
            h(
              'button',
              { type: 'button', className: 'vg-btn vg-btn-primary', onClick: importKnowledgePack, disabled: Boolean(importBusy) },
              importBusy ? t('st.importPackBusy') : t('st.importPackBtn')
            )
          ),
          h(
            'label',
            { htmlFor: 'vg-st-import-merge', className: 'vg-row', style: { marginTop: 6, fontSize: 12, cursor: 'pointer' } },
            h('input', {
              id: 'vg-st-import-merge',
              type: 'checkbox',
              checked: Boolean(importMerge),
              onChange: /** @param {VgCheckedEvent} e */ (e) => setImportMerge(e.target.checked),
              disabled: Boolean(importBusy),
            }),
            h('span', null, t('st.importPackMerge'))
          ),
          h(
            'label',
            { htmlFor: 'vg-st-import-overwrite', className: 'vg-row', style: { marginTop: 6, fontSize: 12, cursor: 'pointer' } },
            h('input', {
              id: 'vg-st-import-overwrite',
              type: 'checkbox',
              checked: Boolean(importOverwrite),
              onChange: /** @param {VgCheckedEvent} e */ (e) => setImportOverwrite(e.target.checked),
              disabled: Boolean(importBusy),
            }),
            h('span', null, t('st.importPackOverwrite'))
          )
        ),
        h('div', { className: 'vg-sep' }),
        h('div', { style: { fontWeight: 600, marginBottom: 6 } }, t('st.depsTitle')),
        env && Object.keys(env).length
          ? h(
              'div',
              { className: 'vg-dep-list' },
              h('div', null, (env.ffmpeg?.ok ? '✅' : '❌') + ' ' + t('st.dep.ffmpeg', { version: env.ffmpeg?.version || env.ffmpeg?.bin || t('st.notInstalled') })),
              h(
                'div',
                null,
                (env.asr?.ok ? '✅' : '❌') +
                  ' ' +
                  t('st.dep.asr', {
                    status: env.asr?.ok ? t('st.dep.asrReady', { model: env.asr.model }) : env.asr?.native === false ? t('st.dep.asrNoNative') : t('st.dep.asrNoModel'),
                  })
              ),
              h('div', null, (env.ytDlp?.ok ? '✅' : '❌') + ' ' + t('st.dep.ytdlp', { version: env.ytDlp?.ok ? env.ytDlp.version : t('st.dep.ytdlpMissing') })),
              h('div', null, (env.qrcode?.ok ? '✅' : '❌') + ' ' + t('st.dep.qrcode')),
              h('div', null, (env.youtube?.proxy ? '✅' : '⚠️') + ' ' + t('st.dep.ytProxy', { proxy: env.youtube?.proxy || t('st.dep.proxyNone') })),
              h('div', null, (env.cookie ? '✅' : 'ℹ️') + ' ' + t('st.dep.biliLogin', { status: env.cookie ? t('st.dep.biliCookieSet') : t('st.dep.biliNoLogin') })),
              h(
                'div',
                null,
                (env.youtube?.cookies ? '✅' : 'ℹ️') + ' ' + t('st.dep.ytCookies', { status: env.youtube?.cookies ? t('st.dep.ytCookiesSet') : t('st.dep.ytCookiesUnset') })
              ),
              h(
                'div',
                null,
                (status?.model ? '✅' : '⚠️') + ' ' + t('st.dep.model', { model: status?.model ? status.model.provider + ' / ' + status.model.model : t('st.dep.modelNone') })
              ),
              h('div', { style: { opacity: 0.55, marginTop: 6 } }, t('st.dep.rootLine', { path: env.dataRoot || '', version: status?.version || '?' }))
            )
          : h('div', { className: 'vg-muted' }, t('st.checking')),
        h('div', { className: 'vg-sep' }),
        h(
          'div',
          { className: 'vg-card' },
          h('div', { style: { fontWeight: 600, marginBottom: 4 } }, t('st.aboutTitle')),
          h('div', { className: 'vg-muted', style: { lineHeight: 1.8 } }, t('st.aboutLine', { version: status?.version || '?' })),
          h('div', { className: 'vg-hint' }, t('st.depsLine')),
          h('div', { className: 'vg-hint' }, t('st.docsLine'))
        )
      );
    }

    /* ---------------- settings dispatcher ---------------- */
    /** @type {Record<string, string>} */
    const SETTINGS_PANEL_ARIA = { bili: 'bili.panelAria', youtube: 'yt.panelAria', transcribe: 'tr.panelAria', storage: 'st.panelAria' };
    /**
     * @param {VgSettingsViewProps} props
     */
    function viewSettings(props) {
      const { settingsTab } = props;
      return h(
        'div',
        { className: 'vg-settings' },
        h(settingsHead),
        h(settingsTabBar, {
          settingsTab,
          status: props.status,
          account: props.account,
          storage: props.storage,
          settings: props.settings,
          loadAccount: props.loadAccount,
          loadStorage: props.loadStorage,
          setSettingsTab: props.setSettingsTab,
          setSettingsMsg: props.setSettingsMsg,
        }),
        h(
          'div',
          {
            role: 'tabpanel',
            id: tabPanelId('settings'),
            'aria-labelledby': tabId('settings', settingsTab),
            'aria-label': t(SETTINGS_PANEL_ARIA[settingsTab] || 'settings.tablistAria'),
          },
          settingsTab === 'bili'
            ? h(settingsBili, props)
            : settingsTab === 'youtube'
              ? h(settingsYoutube, props)
              : settingsTab === 'transcribe'
                ? h(settingsTranscribe, props)
                : h(settingsStorage, props)
        )
      );
    }

    /* ---------------- header and library sidebar ---------------- */
    // Header status labels are composed from structured account fields, never from
    // the host-supplied (Chinese) title, so the English UI stays English. The host's
    // `loginExpired` condition is "cookie saved but not logged in".
    /**
     * @param {VgStatus | null | undefined} status
     */
    function biliHeaderStatus(status) {
      const b = status?.account?.bilibili || {};
      if (b.loggedIn) {
        const who = b.uname || (b.uid ? t('account.uid', { id: b.uid }) : '');
        return who ? t('header.biliSignedIn', { name: who }) : t('settings.sub.loggedIn');
      }
      if (status?.settings?.hasCookie) return t('header.biliExpired');
      return t('header.notLoggedIn');
    }
    /**
     * @param {VgStatus | null | undefined} status
     */
    function youtubeHeaderStatus(status) {
      const y = status?.account?.youtube || {};
      const configured = Boolean(y.cookiesOk || y.cookiesConfigured || status?.settings?.hasYoutubeCookies);
      return configured ? t('header.youtubeConfigured') : t('header.youtubeNotConfigured');
    }
    // listVideos summaries expose state/reviewCount/lastReviewedAt; older records
    // may carry a nested review object instead. Accept both shapes.
    /**
     * @param {VgLibraryItem | null | undefined} v
     */
    function reviewOfLibraryItem(v) {
      return reviewOf(v && (v.state || v.reviewCount !== undefined) ? v : (v && v.review) || v);
    }
    /**
     * @param {VgAppHeaderProps} props
     */
    function appHeader(props) {
      const { status, tab, url, busy, error, packMsg, packBusy, setUrl, setError, setSettingsTab, setTab, openSettings, backFromSettings, doLearn, exportKnowledgePack, openKb } =
        props;
      return h(
        'div',
        { className: 'vg-head' },
        h(
          'div',
          { className: 'vg-head-top' },
          h(
            'div',
            null,
            h('h1', { className: 'vg-title' }, t('app.title'), h('span', { className: 'vg-ver' }, 'v' + (status?.version || '?'))),
            h('div', { className: 'vg-sub' }, t('app.subtitle'))
          ),
          h(
            'div',
            { className: 'vg-pills' },
            h(
              'button',
              {
                type: 'button',
                className: 'vg-pill' + (status?.account?.bilibili?.loggedIn ? ' ok' : ''),
                title: t('header.biliTitle'),
                onClick: () => {
                  setSettingsTab('bili');
                  openSettings();
                },
              },
              t('header.biliStatus', { status: biliHeaderStatus(status) })
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'vg-pill' + (status?.account?.youtube?.cookiesOk ? ' ok' : ''),
                title: t('header.youtubeTitle'),
                onClick: () => {
                  setSettingsTab('youtube');
                  openSettings();
                },
              },
              t('header.youtubeStatus', { status: youtubeHeaderStatus(status) })
            )
          )
        ),
        tab === 'settings'
          ? h(
              'div',
              { className: 'vg-row', style: { marginTop: 10 } },
              h('button', { type: 'button', className: 'vg-btn', onClick: backFromSettings, style: { display: 'inline' } }, t('header.backToLibrary')),
              h('span', { className: 'vg-muted' }, t('header.settingsHint'))
            )
          : h(
              'div',
              { className: 'vg-row', style: { marginTop: 10 } },
              h('input', {
                className: 'vg-input',
                'aria-label': t('header.urlAria'),
                placeholder: t('header.urlPlaceholder'),
                value: url,
                onChange: /** @param {VgValueEvent} e */ (e) => setUrl(e.target.value),
                onKeyDown: /** @param {VgKeyEvent} e */ (e) => {
                  if (e.key === 'Enter' && !busy && !isImeComposing(e)) doLearn(false);
                },
                disabled: !!busy,
              }),
              h('button', { className: 'vg-btn vg-btn-primary', onClick: () => doLearn(false), disabled: !!busy }, busy ? t('header.processing') : t('header.learn')),
              h('button', { className: 'vg-btn', onClick: () => doLearn(true), disabled: !!busy, title: t('header.ingestOnlyTitle') }, t('header.ingestOnly')),
              h('button', { className: 'vg-btn', onClick: openSettings, 'aria-label': t('header.settingsAria') }, t('header.settings')),
              h('button', { type: 'button', className: 'vg-btn vg-btn-kb', onClick: () => openKb && openKb(), title: t('kb.subtitle') }, '◈ ' + t('kb.open')),
              h(
                'button',
                { type: 'button', className: 'vg-btn', onClick: exportKnowledgePack, disabled: packBusy, title: t('header.exportPackTitle') },
                packBusy ? t('header.packing') : t('header.exportPack')
              )
            ),
        packMsg ? h('div', { className: 'vg-banner', role: 'status' }, packMsg) : null,
        error
          ? h(
              'div',
              { className: 'vg-banner err', role: 'alert' },
              error,
              ' ',
              h('button', { type: 'button', className: 'vg-link-btn', onClick: () => setError('') }, t('common.close'))
            )
          : null,
        busy
          ? h(
              'div',
              { className: 'vg-banner' },
              t('header.busyBanner', { busy }),
              ' ',
              h('button', { type: 'button', className: 'vg-link-btn', onClick: () => setTab('progress') }, t('header.view'))
            )
          : null
      );
    }

    /**
     * @param {VgLibraryPaneProps} props
     */
    function libraryPane(props) {
      const {
        library,
        visibleLibrary,
        current,
        libFilter,
        libStatus,
        libTag,
        libCollection,
        libReview,
        libQuery,
        kbSearchHits,
        kbSearchQ,
        kbSearchBusy,
        filtersActive,
        clearFilters,
        clearKbSearch,
        runKbSearch,
        openVideo,
        openHome,
        setLibFilter,
        setLibStatus,
        setLibTag,
        setLibCollection,
        setLibReview,
        setLibQuery,
      } = props;
      return h(
        'div',
        { className: 'vg-lib' },
        h(
          'div',
          { className: 'vg-lib-head' },
          h(
            'div',
            { className: 'vg-row', style: { justifyContent: 'space-between' } },
            h('div', { style: { fontSize: 12, fontWeight: 600, opacity: 0.7 } }, t('library.title', { n: library.length })),
            current ? h('button', { type: 'button', className: 'vg-link-btn vg-lib-home', onClick: openHome }, t('home.open')) : null
          ),
          h(
            'div',
            { className: 'vg-lib-filter', role: 'tablist', 'aria-label': t('library.platformFilterAria') },
            (() => {
              const hasGeneric = library.some(/** @param {VgLibraryItem} v */ (v) => !['bilibili', 'youtube'].includes(v.platform));
              /** @type {Array<[string, string]>} */
              const tabs = [
                ['all', t('library.filter.all')],
                ['bilibili', t('library.filter.bilibili')],
                ['youtube', t('library.filter.youtube')],
              ];
              if (hasGeneric) tabs.push(['generic', t('library.filter.generic')]);
              const tabKeys = tabs.map(([k]) => k);
              return tabs.map(([k, l]) => {
                const n =
                  k === 'all'
                    ? library.length
                    : library.filter(/** @param {VgLibraryItem} v */ (v) => (v.platform === 'youtube' ? 'youtube' : v.platform === 'bilibili' ? 'bilibili' : 'generic') === k)
                        .length;
                return h(
                  'button',
                  tabButtonProps('libfilter', k, libFilter === k, tabKeys, setLibFilter, {
                    key: k,
                    className: 'vg-filter-btn' + (libFilter === k ? ' on' : ''),
                  }),
                  l + ' ' + n
                );
              });
            })()
          ),
          h(
            'select',
            {
              className: 'vg-input vg-lib-status',
              'aria-label': t('library.statusFilterAria'),
              value: libStatus,
              onChange: /** @param {VgValueEvent} e */ (e) => setLibStatus(e.target.value),
            },
            [
              ['any', t('library.status.any')],
              ['done', t('library.status.done')],
              ['pending', t('library.status.pending')],
              ['untranscribed', t('library.status.untranscribed')],
              ['failed', t('library.status.failed')],
            ].map(([k, l]) => h('option', { key: k, value: k }, l))
          ),
          h(
            'select',
            {
              className: 'vg-input vg-lib-status',
              'aria-label': t('library.reviewFilterAria'),
              value: libReview,
              onChange: /** @param {VgValueEvent} e */ (e) => setLibReview(e.target.value),
            },
            [['any', t('library.review.any')], ...REVIEW_STATES.map((s) => [s, t('overview.reviewState.' + s)])].map(([k, l]) => h('option', { key: k, value: k }, l))
          ),
          h(
            'select',
            {
              className: 'vg-input vg-lib-status',
              'aria-label': t('library.collectionFilterAria'),
              value: libCollection,
              onChange: /** @param {VgValueEvent} e */ (e) => setLibCollection(e.target.value),
            },
            [
              h('option', { key: '', value: '' }, t('library.collection.all')),
              ...groupCollections(library.flatMap(/** @param {VgLibraryItem} v */ (v) => (Array.isArray(v.collections) ? v.collections : []))).flatMap((g) => [
                h(
                  'optgroup',
                  { key: 'g:' + g.label, label: g.label },
                  g.options.map((c) => h('option', { key: c, value: c }, c))
                ),
              ]),
            ]
          ),
          h(
            'div',
            { className: 'vg-row', style: { gap: 4 } },
            h('input', {
              className: 'vg-input vg-lib-search',
              type: 'search',
              placeholder: t('library.searchPlaceholder'),
              value: libQuery,
              onChange: /** @param {VgValueEvent} e */ (e) => setLibQuery(e.target.value),
              onKeyDown: /** @param {VgKeyEvent} e */ (e) => {
                if (e.key === 'Enter' && !isImeComposing(e)) runKbSearch();
              },
              'aria-label': t('library.searchAria'),
            }),
            h(
              'button',
              {
                type: 'button',
                className: 'vg-btn vg-btn-sm',
                onClick: runKbSearch,
                disabled: kbSearchBusy || !libQuery.trim(),
                title: t('library.searchTitle'),
              },
              kbSearchBusy ? '…' : t('library.searchBody')
            )
          ),
          h(
            'div',
            { className: 'vg-lib-count' },
            t('library.showing', { shown: visibleLibrary.length, total: library.length }) +
              (libTag ? ' · #' + libTag : '') +
              (libCollection ? ' · ' + t('library.collection.label', { name: libCollection }) : ''),
            filtersActive ? h('button', { type: 'button', className: 'vg-link-btn', onClick: clearFilters }, t('library.clearFilters')) : null
          ),
          kbSearchHits !== null
            ? h(
                'div',
                { className: 'vg-kb-hits' },
                h(
                  'div',
                  { className: 'vg-muted' },
                  t('library.kbSearchSummary', { q: kbSearchQ || libQuery, n: kbSearchHits.length }),
                  h('button', { type: 'button', className: 'vg-link-btn', onClick: clearKbSearch }, t('library.clear'))
                ),
                kbSearchHits.slice(0, 8).map(
                  /** @param {VgLibrarySearchHit} hit */ (hit) =>
                    h(
                      'button',
                      {
                        key: hit.id,
                        type: 'button',
                        className: 'vg-kb-hit',
                        onClick: () => {
                          openVideo(hit.id);
                          clearKbSearch();
                        },
                      },
                      h('strong', null, hit.title),
                      h('div', { className: 'vg-muted' }, (hit.snippet || '').slice(0, 110))
                    )
                )
              )
            : null
        ),
        h(
          'div',
          { className: 'vg-lib-list', id: tabPanelId('libfilter'), role: 'tabpanel', 'aria-labelledby': tabId('libfilter', libFilter) },
          !library.length
            ? h('div', { className: 'vg-lib-empty' }, t('library.emptyTitle'), h('br'), t('library.emptyHint'))
            : visibleLibrary.length
              ? visibleLibrary.map(
                  /** @param {VgLibraryItem} v */ (v) =>
                    h(
                      'div',
                      {
                        key: v.id,
                        className: 'vg-lib-item' + (current?.meta?.id === v.id ? ' on' : ''),
                        // Unlabelled blank-area clicks still open the row; keyboard users
                        // use the real button below, which is the only tabbable control.
                        onClick: () => openVideo(v.id),
                      },
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'vg-lib-open',
                          // Stop the bubbling row click from opening the same video twice.
                          onClick: /** @param {VgMouseEvent} ev */ (ev) => {
                            if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
                            return openVideo(v.id);
                          },
                        },
                        h('span', { className: 'vg-lib-t' }, v.title),
                        h(
                          'span',
                          { className: 'vg-lib-m' },
                          v.favorite ? h('span', { title: t('library.favoriteTitle') }, '★') : null,
                          v.invalid ? h('span', { className: 'vg-badge vg-badge-invalid', title: v.metaError || t('library.invalidMetaTitle') }, t('library.invalidMeta')) : null,
                          h('span', { className: 'vg-platform ' + platformClass(v.platform) }, platformLabel(v.platform)),
                          h('span', null, v.author || ''),
                          h('span', null, clock(v.duration)),
                          v.hasSummary ? h('span', { className: 'vg-badge' }, t('library.badge.summary')) : null,
                          v.hasNotes ? h('span', { className: 'vg-badge' }, t('library.badge.notes')) : null,
                          h('span', { className: 'vg-badge vg-review-badge vg-review-' + reviewOfLibraryItem(v).state }, t('overview.reviewState.' + reviewOfLibraryItem(v).state))
                        )
                      ),
                      v.collections && v.collections.length
                        ? h(
                            'div',
                            { className: 'vg-lib-tags' },
                            v.collections.slice(0, 5).map(
                              /** @param {string} c */ (c) =>
                                h(
                                  'button',
                                  {
                                    key: c,
                                    type: 'button',
                                    className: 'vg-tag vg-collection-chip',
                                    onClick: /** @param {VgMouseEvent} ev */ (ev) => {
                                      ev.stopPropagation();
                                      setLibCollection(c === libCollection ? '' : c);
                                      setLibQuery('');
                                    },
                                  },
                                  '📁 ' + c
                                )
                            )
                          )
                        : null,
                      v.tags && v.tags.length
                        ? h(
                            'div',
                            { className: 'vg-lib-tags' },
                            v.tags.slice(0, 5).map(
                              /** @param {string} tag */ (tag) =>
                                h(
                                  'button',
                                  {
                                    key: tag,
                                    type: 'button',
                                    className: 'vg-tag',
                                    onClick: /** @param {VgMouseEvent} ev */ (ev) => {
                                      ev.stopPropagation();
                                      setLibTag(tag === libTag ? '' : tag);
                                      setLibQuery('');
                                    },
                                  },
                                  '#' + tag
                                )
                            )
                          )
                        : null
                    )
                )
              : h(
                  'div',
                  { className: 'vg-lib-empty' },
                  t('library.noMatches'),
                  h('br'),
                  h('button', { type: 'button', className: 'vg-btn vg-btn-sm', onClick: clearFilters, style: { marginTop: 8 } }, t('library.clearFilters'))
                )
        )
      );
    }

    /* ---------------- stateful container ----------------
     * StudyApp owns no markup of its own: useStudyState() provides the
     * state bag (state, setters, loaders, actions), this function derives the
     * filter/tab view data and wires explicit props into the extracted views.
     */
    function StudyApp() {
      const state = useStudyState();
      const {
        status,
        library,
        current,
        tab,
        url,
        busy,
        activeJobId,
        logs,
        error,
        flashOpen,
        quizShow,
        question,
        askBusy,
        settings,
        settingsMsg,
        settingsTab,
        account,
        storage,
        ytCookieText,
        ytTestMsg,
        ytTestBusy,
        storageMsg,
        libFilter,
        libStatus,
        libTag,
        libCollection,
        libReview,
        kbSearchHits,
        kbSearchQ,
        kbSearchBusy,
        tagEdit,
        collectionEdit,
        reviewBusy,
        favBusy,
        packBusy,
        packMsg,
        partial,
        libQuery,
        qr,
        qrMsg,
        qrLeft,
        jobProgress,
        dialog,
        importDir,
        importOverwrite,
        importMerge,
        importBusy,
        jobHistory,
        jobHistoryBusy,
        jobHistoryMsg,
        jobHistoryErr,
        loadJobHistory,
        clearJobHistory,
        home,
        seek,
        homeAll,
        ytLogin,
        ytLoginMsg,
        ytLoginBusy,
        setTab,
        setUrl,
        setError,
        setSettingsTab,
        editSettings,
        setSettingsMsg,
        setStorageMsg,
        setYtCookieText,
        setFlashOpen,
        setQuizShow,
        setTagEdit,
        setCollectionEdit,
        setQuestion,
        setLibFilter,
        setLibStatus,
        setLibTag,
        setLibCollection,
        setLibReview,
        setLibQuery,
        setKbSearchHits,
        setPartial,
        setImportDir,
        setImportOverwrite,
        setImportMerge,
        setImportBusy,
        setHomeAll,
        setSeek,
        mediaRef,
        ytFileRef,
        loadStatus,
        loadAccount,
        loadStorage,
        closeDialog,
        openSettings,
        backFromSettings,
        runKbSearch,
        clearKbSearch,
        saveTagsFor,
        saveCollectionsFor,
        setReviewState,
        toggleFavorite,
        exportKnowledgePack,
        openVideo,
        openHome,
        openFromHome,
        cancelJob,
        doLearn,
        doTabAction,
        doExport,
        doExportSrt,
        doDelete,
        ask,
        runJob,
        goKb,
        kbReturnRef,
        kbAskSeedRef,
        openBiliQr,
        closeBiliQr,
        testYoutube,
        ownBiliSave,
        ownYoutubeSave,
        ownTranscribeSave,
        biliLogout,
        saveYtCookieText,
        onPickYtCookieFile,
        clearYtCookies,
        cleanStorage,
        openFolder,
        copyPath,
        importKnowledgePack,
        startChromeLogin,
        cancelChromeLogin,
        finishChromeLogin,
      } = state;

      const authedYt = Boolean(account?.youtube?.cookies?.configured);

      /** @type {Array<[string, string]>} */
      const tabs = [
        ['overview', t('tabs.overview')],
        ['summary', t('tabs.summary')],
        ['notes', t('tabs.notes')],
        ['mindmap', t('tabs.mindmap')],
        ['cards', t('tabs.cards')],
        ['quiz', t('tabs.quiz')],
        ['transcript', t('tabs.transcript')],
        ['ask', t('tabs.ask')],
      ];
      const meta = current?.meta;
      const studyKeys = tabs.map(([k]) => k);
      if (busy || tab === 'progress') studyKeys.push('progress');
      /**
       * @param {string} k
       */
      const studyTabProps = (k) => tabButtonProps('study', k, tab === k, studyKeys, setTab);
      // A knowledge-base hit jumps inside the same StudyApp: load the video, pick the
      // study view that matches the hit kind, then seek the timestamp (no panel switch).
      /**
       * @param {VgKbHitRef} hit
       */
      const openKbHit = (hit) => {
        if (!hit || !hit.id) return Promise.resolve(null);
        const kindTab =
          hit.kind === 'transcript'
            ? 'transcript'
            : hit.kind === 'card'
              ? 'cards'
              : hit.kind === 'quiz'
                ? 'quiz'
                : hit.kind === 'notes'
                  ? 'notes'
                  : hit.kind === 'meta'
                    ? 'overview'
                    : 'summary';
        const sec = Math.max(0, Math.floor(Number(hit.start) || 0));
        return openVideo(/** @type {string} */ (hit.id)).then((data) => {
          if (data) {
            setTab(kindTab);
            if (sec > 0) setSeek({ id: /** @type {string} */ (hit.id), sec });
          }
          return data;
        });
      };

      const q = libQuery.trim().toLowerCase();
      // The "generic" tab is only offered while the library has a generic-site video.
      // After deleting the last one, fall back to All instead of an empty, unlabelled view.
      const hasGeneric = library.some((v) => !['bilibili', 'youtube'].includes(v.platform));
      const activeFilter = libFilter === 'generic' && !hasGeneric ? 'all' : libFilter;
      // The knowledge-base view and the sidebar library share one filter set (P2-12):
      // platform/tag/collection chosen in either place is reflected in the other.
      /** @type {VgKbFilters} */
      const kbFilters = { platform: activeFilter, tag: libTag, collection: libCollection };
      /**
       * @param {string} key
       * @param {string} value
       */
      const setKbFilter = (key, value) => {
        if (key === 'platform') setLibFilter(value);
        else if (key === 'tag') setLibTag(value);
        else if (key === 'collection') setLibCollection(value);
      };
      /**
       * @param {VgLibraryItem} v
       */
      const statusOf = (v) => {
        if (v.error) return 'failed';
        // Imported knowledge packs have no local transcript/media (transcriptSource
        // is null) but do carry study artifacts. Treat them by their artifacts,
        // otherwise a pack with summary+notes would be filed as "not transcribed".
        if (v.hasSummary || v.hasNotes) return v.hasSummary && v.hasNotes ? 'done' : 'pending';
        if (!v.transcriptSource) return 'untranscribed';
        return 'pending';
      };
      const visibleLibrary = library.filter((v) => {
        if (activeFilter !== 'all' && (v.platform === 'youtube' ? 'youtube' : v.platform === 'bilibili' ? 'bilibili' : 'generic') !== activeFilter) return false;
        if (libStatus !== 'any' && statusOf(v) !== libStatus) return false;
        if (libReview !== 'any' && (REVIEW_STATES.includes(v.state) ? v.state : reviewOf(v.review).state) !== libReview) return false;
        if (libCollection && !(Array.isArray(v.collections) && v.collections.some((c) => c === libCollection || String(c).startsWith(libCollection + '/')))) return false;
        if (libTag && !(Array.isArray(v.tags) && v.tags.includes(libTag))) return false;
        if (!q) return true;
        return (
          String(v.title || '')
            .toLowerCase()
            .includes(q) ||
          String(v.author || '')
            .toLowerCase()
            .includes(q) ||
          String(v.id || '')
            .toLowerCase()
            .includes(q)
        );
      });
      const filtersActive = activeFilter !== 'all' || libStatus !== 'any' || libReview !== 'any' || Boolean(libCollection) || Boolean(libTag) || Boolean(q);
      const clearFilters = () => {
        setLibFilter('all');
        setLibStatus('any');
        setLibReview('any');
        setLibCollection('');
        setLibTag('');
        setLibQuery('');
        setKbSearchHits(null);
      };
      const currentHidden = Boolean(current && !visibleLibrary.some((v) => v.id === current.meta.id));

      const settingsProps = {
        settingsTab,
        status,
        settings,
        settingsMsg,
        setSettings: editSettings,
        setSettingsTab,
        setSettingsMsg,
        account,
        storage,
        storageMsg,
        loadStatus,
        loadAccount,
        loadStorage,
        setStorageMsg,
        qr,
        qrMsg,
        qrLeft,
        ytCookieText,
        setYtCookieText,
        ytTestBusy,
        ytTestMsg,
        ytLogin,
        ytLoginMsg,
        ytLoginBusy,
        startChromeLogin,
        cancelChromeLogin,
        finishChromeLogin,
        authedYt,
        ytFileRef,
        openBiliQr,
        closeBiliQr,
        ownBiliSave,
        ownYoutubeSave,
        ownTranscribeSave,
        biliLogout,
        testYoutube,
        saveYtCookieText,
        onPickYtCookieFile,
        clearYtCookies,
        cleanStorage,
        openFolder,
        copyPath,
        importDir,
        importOverwrite,
        importMerge,
        importBusy,
        setImportDir,
        setImportOverwrite,
        setImportMerge,
        setImportBusy,
        importKnowledgePack,
      };

      return h(
        'div',
        { className: 'vg-root' },
        h(appHeader, {
          status,
          tab,
          url,
          busy,
          error,
          packMsg,
          packBusy,
          setUrl,
          setError,
          setSettingsTab,
          setTab,
          openSettings,
          backFromSettings,
          doLearn,
          exportKnowledgePack,
          openKb: goKb,
        }),
        h(
          'div',
          { className: 'vg-body' },
          h(libraryPane, {
            library,
            visibleLibrary,
            current,
            libFilter: activeFilter,
            libStatus,
            libTag,
            libCollection,
            libReview,
            libQuery,
            kbSearchHits,
            kbSearchQ,
            kbSearchBusy,
            filtersActive,
            clearFilters,
            clearKbSearch,
            runKbSearch,
            openVideo,
            openHome,
            setLibFilter,
            setLibStatus,
            setLibTag,
            setLibCollection,
            setLibReview,
            setLibQuery,
          }),
          h(
            'div',
            { className: 'vg-main' },
            current && tab !== 'settings' && tab !== 'kb'
              ? h(
                  React.Fragment,
                  null,
                  h(
                    'div',
                    { className: 'vg-tabs', role: 'tablist', 'aria-label': t('tabs.studyAria') },
                    tabs.map(([k, l]) => h('button', { key: k, className: 'vg-tab' + (tab === k ? ' on' : ''), ...studyTabProps(k) }, l)),
                    h(
                      'button',
                      { key: 'progress', className: 'vg-tab' + (tab === 'progress' ? ' on' : ''), ...studyTabProps('progress'), style: { display: busy ? undefined : 'none' } },
                      t('tabs.progress')
                    )
                  ),
                  tab === 'progress' ? null : h(playerBar, { meta, mediaRef, seek })
                )
              : null,
            h(
              'div',
              {
                className: 'vg-content' + (tab === 'kb' ? ' vg-content-kb' : ''),
                ...(current && tab !== 'settings' && tab !== 'kb' ? { role: 'tabpanel', id: tabPanelId('study'), 'aria-labelledby': tabId('study', tab) } : {}),
              },
              tab === 'settings'
                ? h(viewSettings, settingsProps)
                : tab === 'kb'
                  ? h(KbApp, {
                      canGoStudy: true,
                      openStudy: () => setTab(kbReturnRef.current || 'overview'),
                      onOpenHit: openKbHit,
                      library,
                      askSeedRef: kbAskSeedRef,
                      filters: kbFilters,
                      onFilterChange: setKbFilter,
                      runJob,
                      cancelJob,
                      busy,
                      jobProgress,
                      logs,
                      error,
                    })
                  : tab === 'progress'
                    ? h(viewProgress, {
                        busy,
                        error,
                        activeJobId,
                        cancelJob,
                        logs,
                        current,
                        setTab,
                        jobProgress,
                        jobHistory,
                        jobHistoryBusy,
                        jobHistoryMsg,
                        jobHistoryErr,
                        loadJobHistory,
                        clearJobHistory,
                      })
                    : h(
                        React.Fragment,
                        null,
                        currentHidden
                          ? h(
                              'div',
                              { className: 'vg-banner', role: 'status' },
                              t('app.filteredOut'),
                              h('button', { type: 'button', className: 'vg-btn vg-btn-sm', onClick: clearFilters }, t('app.backToAll'))
                            )
                          : null,
                        h(partialBanner, { partial, current, doTabAction, setPartial }),
                        !current
                          ? h(viewHome, { home, library, openVideo, openFromHome, homeAll, setHomeAll, setSeek, openKb: goKb })
                          : tab === 'overview'
                            ? h(viewOverview, {
                                meta,
                                busy,
                                doDelete,
                                doExport,
                                doExportSrt,
                                doTabAction,
                                favBusy,
                                reviewBusy,
                                saveTagsFor,
                                setTagEdit,
                                tagEdit,
                                toggleFavorite,
                                saveCollectionsFor,
                                setCollectionEdit,
                                collectionEdit,
                                setReviewState,
                              })
                            : tab === 'summary'
                              ? h(viewSummary, { current, meta, busy, doTabAction })
                              : tab === 'notes'
                                ? h(viewNotes, { current, meta, busy, doTabAction })
                                : tab === 'mindmap'
                                  ? h(viewMindmap, { current, meta, busy, doTabAction })
                                  : tab === 'cards'
                                    ? h(viewCards, { current, meta, busy, doTabAction, flashOpen, setFlashOpen })
                                    : tab === 'quiz'
                                      ? h(viewQuiz, { current, meta, busy, doTabAction, quizShow, setQuizShow })
                                      : tab === 'transcript'
                                        ? h(viewTranscript, { current, meta })
                                        : tab === 'ask'
                                          ? h(viewAsk, { current, meta, question, setQuestion, ask, askBusy })
                                          : h(viewOverview, {
                                              meta,
                                              busy,
                                              doDelete,
                                              doExport,
                                              doExportSrt,
                                              doTabAction,
                                              favBusy,
                                              reviewBusy,
                                              saveTagsFor,
                                              setTagEdit,
                                              tagEdit,
                                              toggleFavorite,
                                              saveCollectionsFor,
                                              setCollectionEdit,
                                              collectionEdit,
                                              setReviewState,
                                            })
                      )
            )
          )
        ),
        h(ConfirmDialog, { dialog, onClose: closeDialog })
      );
    }
    /**
     * @param {VgPanelIconProps} props
     */
    function PanelIcon(props) {
      const size = (props && props.size) || 18;
      return h(
        'svg',
        { width: size, height: size, viewBox: '0 0 36 36', fill: 'none', 'aria-hidden': 'true' },
        h('path', { d: 'M7 27.5c0-5.2 2.6-9.7 7.8-13.4 1.7-1.2 3.5-2.3 5.4-3.3', stroke: 'currentColor', strokeWidth: 2.8, strokeLinecap: 'round' }),
        h('path', { d: 'M11.2 27.5c.3-4 2.3-7 6-9.7 1.9-1.4 4-2.5 6.2-3.3', stroke: 'currentColor', strokeWidth: 2.8, strokeLinecap: 'round', opacity: 0.55 }),
        h('path', { d: 'M23.4 21.6c1.9-1.3 3.8-2.2 5.7-2.8', stroke: 'currentColor', strokeWidth: 2.8, strokeLinecap: 'round', opacity: 0.55 }),
        h('circle', { cx: 7, cy: 27.5, r: 2.6, fill: 'currentColor' })
      );
    }

    return {
      inject: ['slots', 'locale'],
      /** @param {VgPluginContext} ctx */
      apply(ctx) {
        const locale = ctx.locale;
        if (locale && typeof locale.register === 'function') {
          const register = locale.register;
          ctx.effect(function () {
            return register.call(locale, I18N_NS, { zh: ZH, en: EN });
          }, 'dsh-vidglean: dictionaries');
        }
        bindLocale(ctx && ctx.locale);

        ctx.effect(function () {
          const el = document.createElement('style');
          el.setAttribute('data-dsh-vidglean', '1');
          el.textContent = CSS;
          document.head.appendChild(el);
          return function () {
            try {
              el.remove();
            } catch (e) {}
          };
        }, 'dsh-vidglean: styles');

        ctx.slots.inject('sidebar.panellist', function () {
          return ctx.slots.register(
            {
              name: 'sidebar.panellist',
              id: PANEL_ID,
              order: 30,
              label() {
                return t('app.title');
              },
              locale: I18N_NS,
            },
            PanelIcon
          );
        });

        ctx.slots.inject('main', function () {
          return ctx.slots.register({ name: 'main', key: PANEL_ID, locale: I18N_NS }, function StudyPage() {
            return h(StudyApp);
          });
        });
      },
    };
  },
});
