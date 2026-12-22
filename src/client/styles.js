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
      .vg-askall-trigger{padding-top:2px}
      .vg-askall{flex:none;max-height:62%;overflow:auto;border-top:1px solid var(--dsw-alias-border-l1);padding:8px 10px;background:var(--dsw-alias-bg-layer-1)}
      .vg-askall-head{display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;font-size:12px}
      .vg-askall .vg-askbar{margin-top:6px}
      .vg-askall-result{margin-top:8px}
      .vg-askall-cites{margin-top:8px;border-top:1px dashed var(--dsw-alias-border-l1);padding-top:6px}
      .vg-askall-cite{font-size:11px;line-height:1.6;margin:3px 0}
      .vg-askall-jump{font-size:11px;text-align:left}
      .vg-askall-sources{margin-top:6px;font-size:11px}
      .vg-askall-source{padding:2px 0}
      .vg-askall .vg-a{font-size:12px}
      .vg-askall .vg-q{font-size:12px}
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
    `;
