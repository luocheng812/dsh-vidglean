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
