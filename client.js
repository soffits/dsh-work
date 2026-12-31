window.__ModuleLoader__.load({
  id: '@soffits/dsh-work',
  factory(require) {
    const React = require('react')
    const { Button, Pill, Tag, StateDot, SegmentedTabs, SegmentedControl, MarkdownText, Input, Modal, PathLabel, IconPlusOutlineRegular, IconBranchOutlineRegular, IconChevronLeftOutlineRegular, IconChevronDownOutlineRegular, IconChevronRightOutlineRegular, IconCheckCircleOutlineRegular, IconPlayOutlineRegular, IconPauseOutlineRegular } = require('@deepseek-ai/dsh-client-ui-primitives')
    const h = React.createElement
    const { useState, useEffect, useRef, useCallback, useMemo, useSyncExternalStore, Fragment } = React

    const NS = 'dsh-work'
    const PANEL = 'dsh-work'
    const LINK = 'work'
    const STYLE_ID = 'dsh-work-style'
    const SHOWN = { 'needs-owner': 8, doing: 6, waiting: 6, done: 4 }
    const TONE = { 'needs-owner': 'warn', doing: 'accent', waiting: 'muted', done: 'ok' }
    const TILE = { 'needs-owner': ['circle-alert', 'warn'], doing: ['activity', 'accent'], waiting: ['hourglass', 'muted'], done: ['circle-check', 'ok'] }
    const TAG = { 'needs-owner': 'warning', doing: 'info', waiting: 'neutral', paused: 'quiet', closed: 'success' }
    const TASK_ORDER = ['running', 'review', 'blocked', 'queued', 'failed', 'done']
    const TASK_TONE = { running: 'ok', review: 'accent', blocked: 'warn', queued: 'muted', failed: 'bad', done: 'ok' }
    const TASK_TAG = { running: 'success', review: 'info', blocked: 'warning', queued: 'neutral', failed: 'danger', done: 'quiet' }
    const POST_TAG = { finding: 'info', 'dead-end': 'warning', note: 'neutral' }
    const FEED_SHOWN = 30
    const HOLD_CODES = ['outside', 'private', 'dirty', 'conflict']
    const GRAPH_WIDE = 700
    const GRAPH_ROOM = 1000
    const REPLAY_MS = 450
    const MODE_KEY = 'dsh-work.project-view'
    const STEP_EDGE = { dispatch: 'in', requeue: 'in', begin: 'work', post: 'work', deliver: 'work', report: 'out', check: 'out', settle: 'out', ask: 'out', answer: 'out', accept: 'out' }
    const DONE_SHOWN = 3
    const api = path => new URL(`api/work/${path}`, document.baseURI).href

    const CSS = `
.wk-page{display:flex;flex-direction:column;width:100%;height:100%;min-width:0;min-height:0;overflow:hidden;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base);font-size:14px;line-height:1.6;line-break:strict;overflow-wrap:anywhere}
.wk-page :focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}
.wk-page .uk-composerInput:focus-visible{outline:none}
.wk-head{flex:none;display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;padding:28px clamp(16px,3vw,40px) 12px}
[data-platform=darwin] .wk-head{padding-top:calc(28px + var(--dsh-frame-top-clearance,0px))}
.wk-head h1{margin:0;font-size:20px;line-height:28px;font-weight:500}
.wk-headLive{flex:1;min-width:0;font-size:13px;color:var(--dsw-alias-label-tertiary)}
.wk-tabCount{margin-left:6px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-tertiary)}
.wk-tabCount[data-alert]{display:inline-block;min-width:16px;height:16px;padding:0 4px;box-sizing:border-box;border-radius:8px;background:var(--dsw-alias-state-error-primary);color:#fff;font-size:10px;font-weight:600;line-height:16px;text-align:center}
.wk-scroll{flex:1;min-height:0;overflow:auto;scrollbar-gutter:stable}
.wk-board{padding:4px clamp(16px,3vw,40px) 40px}
.wk-columns{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;align-items:start}
.wk-column{display:flex;flex-direction:column;gap:8px;min-width:0;padding:10px;border-radius:14px;background:var(--dsw-alias-bg-layer-1);transition:box-shadow .3s}
.wk-column[data-flash]{box-shadow:0 0 0 2px var(--dsw-alias-state-business-primary)}
.wk-columnHead{display:flex;align-items:center;gap:8px;padding:2px 4px;font-weight:500}
.wk-columnHead .wk-n{margin-left:auto}
.wk-dot{flex:none;width:8px;height:8px;border-radius:50%}
.wk-n{font-size:12px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-tertiary)}
.wk-card{display:flex;flex-direction:column;gap:4px;width:100%;box-sizing:border-box;padding:10px 12px;border:.5px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-alias-bg-base);color:inherit;font:inherit;text-align:left;cursor:pointer;transition:border-color .15s,box-shadow .15s,transform .12s}
@media (hover:hover){.wk-card:hover{border-color:var(--dsw-alias-border-l3);box-shadow:0 2px 10px rgba(0,0,0,.06)}}
.wk-card:active{transform:scale(.985)}
.wk-card[data-live]{border-left:3px solid var(--dsw-alias-state-success-primary)}
.wk-cardTop{display:flex;align-items:center;gap:6px;min-width:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.wk-cardWorker{display:inline-flex;align-items:center;gap:4px;margin-left:auto;min-width:0;max-width:55%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:var(--dsw-alias-label-tertiary)}
.wk-card[data-live] .wk-cardWorker{color:var(--dsw-alias-state-success-primary)}
.wk-cardTitle{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:14px;line-height:21px}
.wk-cardMeta{display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.wk-cardMeta>span{display:inline-flex;align-items:center;gap:4px}
.wk-cardMeta [data-tone=warn]{color:var(--dsw-alias-state-warn-primary)}
.wk-cardMeta [data-tone=ok]{color:var(--dsw-alias-state-success-primary)}
.wk-cardLast{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;margin-top:2px;padding-top:6px;border-top:.5px solid var(--dsw-alias-border-l2);font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.wk-cardLast b{font-weight:500;color:var(--dsw-alias-label-primary)}
.wk-card[data-done] .wk-cardTitle{color:var(--dsw-alias-label-secondary)}
.wk-badges{display:inline-flex;gap:4px;margin-left:auto}
.wk-badge{min-width:16px;height:16px;padding:0 4px;box-sizing:border-box;border-radius:8px;background:var(--dsw-alias-state-business-primary);color:#fff;font-size:10px;font-weight:600;line-height:16px;text-align:center}
.wk-badge[data-alert]{background:var(--dsw-alias-state-error-primary)}
.wk-n[data-tone=warn]{font-weight:600;color:var(--dsw-alias-state-warn-primary)}
.wk-live{display:flex;flex-direction:column;gap:8px;margin-bottom:12px;padding:10px;border-radius:14px;background:var(--dsw-alias-bg-layer-1)}
.wk-liveList{display:flex;flex-wrap:wrap;gap:6px 8px}
.wk-liveItem{display:inline-flex;align-items:center;gap:2px;min-width:0;max-width:100%;min-height:28px;padding:0 4px 0 0;border:.5px solid var(--dsw-alias-border-l2);border-radius:14px;background:var(--dsw-alias-bg-base)}
.wk-liveItem[data-orphan]{border-color:var(--dsw-alias-state-warn-primary)}
.wk-liveSession,.wk-liveIssue{display:inline-flex;align-items:center;gap:6px;min-width:0;padding:0 6px 0 10px;border:0;border-radius:14px;background:none;color:inherit;font:inherit;font-size:12px;line-height:18px;cursor:pointer}
.wk-liveSession>span:last-child{min-width:0;max-width:34ch;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wk-liveIssue{flex:none;padding:0 8px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}
@media (hover:hover){.wk-liveSession:hover,.wk-liveIssue:hover{background:var(--dsw-alias-interactive-bg-hover)}}
.wk-more{align-self:flex-start}
.wk-switch{margin-bottom:12px;overflow-x:auto;scrollbar-width:none}
.wk-switch>*{width:max-content}
.wk-chats{flex:1;min-height:0;display:grid;grid-template-columns:minmax(260px,340px) minmax(0,1fr);border-top:.5px solid var(--dsw-alias-border-l2)}
.wk-list{display:flex;flex-direction:column;min-width:0;min-height:0;border-right:.5px solid var(--dsw-alias-border-l2)}
.wk-listTools{flex:none;display:flex;flex-wrap:wrap;gap:8px;padding:10px 12px 6px}
.wk-listRows{flex:1;min-height:0;overflow:auto;padding:0 6px 24px}
.wk-section{display:flex;align-items:center;gap:6px;width:100%;padding:12px 10px 4px;border:0;background:none;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:12px;line-height:18px;text-align:left}
button.wk-section{cursor:pointer;min-height:36px}
.wk-room{position:relative;display:flex;flex-direction:column;min-width:0;min-height:0}
.wk-roomHead{flex:none;display:flex;flex-direction:column;gap:8px;padding:12px 16px;border-bottom:.5px solid var(--dsw-alias-border-l2)}
.wk-roomTitle{display:flex;align-items:flex-start;gap:8px;min-width:0}
.wk-roomTitle h2{flex:1;min-width:0;margin:0;font-size:16px;line-height:24px;font-weight:500}
.wk-roomNumber{flex:none;font-size:13px;line-height:24px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}
.wk-facts{display:grid;grid-template-columns:auto 1fr;gap:4px 14px;margin:0;font-size:13px;line-height:20px}
.wk-facts dt{color:var(--dsw-alias-label-tertiary)}
.wk-facts dd{display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-width:0;margin:0}
.wk-step{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;padding:0;border:0;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
.wk-step[data-open]{-webkit-line-clamp:unset}
.wk-chip{display:inline-flex;align-items:center;gap:5px;max-width:100%;min-height:26px;padding:0 9px;border:.5px solid var(--dsw-alias-border-l2);border-radius:13px;background:var(--dsw-alias-bg-layer-1);color:inherit;font:inherit;font-size:12px;line-height:18px;cursor:pointer;transition:background-color .12s,transform .12s}
@media (hover:hover){.wk-chip:hover{background:var(--dsw-alias-interactive-bg-hover)}}
.wk-chip:active{transform:scale(.96)}
.wk-chip>span:last-child{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wk-canvas{display:flex;flex-direction:column;min-height:0;border:.5px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-alias-bg-layer-1)}
.wk-canvasToggle{display:flex;align-items:center;gap:6px;width:100%;padding:6px 10px;border:0;border-radius:12px;background:none;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;font-weight:500;line-height:20px;text-align:left;cursor:pointer}
.wk-canvasBody{max-height:min(34vh,360px);overflow:auto;padding:0 12px 10px;font-size:13px}
.wk-timeline{flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:10px;padding:16px clamp(12px,3vw,28px) 12px}
.wk-who{display:inline-flex;align-items:center;gap:5px;padding:0;border:0;background:none;color:inherit;font:inherit;cursor:pointer}
.wk-who[disabled]{cursor:default}
.wk-milestone{display:flex;align-items:center;gap:6px;min-width:0}
.wk-milestone>span:last-child{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wk-jumps{position:absolute;right:20px;bottom:calc(var(--wk-dock,96px) + 12px);display:flex;flex-direction:column;align-items:flex-end;gap:8px;pointer-events:none}
.wk-jumps>*{pointer-events:auto;box-shadow:0 4px 14px rgba(0,0,0,.14)}
.wk-dock{flex:none;padding:8px clamp(12px,3vw,28px) 14px;border-top:.5px solid var(--dsw-alias-border-l2)}
.wk-note{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;margin:0;font-size:13px;color:var(--dsw-alias-label-tertiary)}
.wk-target{margin:0 0 6px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.wk-target[data-tone=warn]{color:var(--dsw-alias-state-warn-primary)}
.wk-empty{padding:48px 20px;text-align:center;color:var(--dsw-alias-label-tertiary)}
.wk-error{margin:8px 16px;color:var(--dsw-alias-state-error-primary)}
.wk-placeholder{display:grid;place-items:center;height:100%;color:var(--dsw-alias-label-tertiary)}
.wk-sideIcon{position:relative;display:inline-flex}
.wk-sideBadge{position:absolute;top:-5px;right:-8px;min-width:14px;height:14px;padding:0 3px;box-sizing:border-box;border-radius:7px;background:var(--dsw-alias-state-error-primary);color:#fff;font-size:9px;font-weight:600;line-height:14px;text-align:center;pointer-events:none}
.wk-tabCount[data-alert=warn],.wk-badge[data-alert=warn],.wk-sideBadge[data-alert=warn]{background:var(--dsw-alias-state-warn-primary)}
.wk-projects{padding:4px clamp(16px,3vw,40px) 40px}
.wk-h{display:flex;align-items:center;gap:8px;min-height:28px;margin:0 0 8px;font-size:13px;line-height:20px;font-weight:500;color:var(--dsw-alias-label-secondary)}
.wk-grow{flex:1}
.wk-asks{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr));gap:10px;margin-bottom:16px}
.wk-ask{display:flex;flex-direction:column;gap:8px;min-width:0;margin:0;padding:10px 12px;border:.5px solid var(--dsw-alias-border-l2);border-left:3px solid var(--dsw-alias-state-warn-primary);border-radius:12px;background:var(--dsw-alias-bg-base)}
.wk-askTop{display:flex;flex-wrap:wrap;gap:2px 8px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.wk-askTop b{font-weight:500;color:var(--dsw-alias-label-primary)}
.wk-askText{margin:0;white-space:pre-wrap}
.wk-askOptions{display:flex;flex-wrap:wrap;gap:6px}
.wk-askAnswer{display:flex;align-items:center;gap:6px}
.wk-askAnswer>:first-child{flex:1;min-width:0}
.wk-askError{margin:0;font-size:13px;color:var(--dsw-alias-state-error-primary)}
.wk-pj{display:grid;grid-template-columns:minmax(220px,280px) minmax(0,1fr);gap:16px;align-items:start}
.wk-pjList{display:flex;flex-direction:column;gap:4px;min-width:0;padding:10px;border-radius:14px;background:var(--dsw-alias-bg-layer-1)}
.wk-pjRow{display:flex;align-items:flex-start;border:.5px solid transparent;border-radius:12px;transition:background-color .12s,border-color .12s}
.wk-pjRow[data-active]{border-color:var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-base)}
@media (hover:hover){.wk-pjRow:not([data-active]):hover{background:var(--dsw-alias-interactive-bg-hover)}}
.wk-pjOpen{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;padding:10px 4px 10px 12px;border:0;border-radius:12px;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer;transition:transform .12s}
.wk-pjOpen:active{transform:scale(.985)}
.wk-pjName{display:flex;align-items:center;gap:8px;font-weight:500}
.wk-pjName>span:first-child{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wk-pjLead{flex:none;margin:6px 6px 0 0}
.wk-path{display:block;min-width:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.wk-counts{display:flex;flex-wrap:wrap;gap:2px 10px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.wk-counts>span{display:inline-flex;align-items:center;gap:4px}
.wk-pjPage{min-width:0}
.wk-pjHead{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;margin-bottom:12px}
.wk-pjHead h2{margin:0;font-size:17px;line-height:24px;font-weight:500}
.wk-pjHead>div{flex:1;min-width:0}
.wk-pjHead>.wk-pjMode{flex:none}
.wk-pjCols{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:16px;align-items:start}
.wk-pjCol{min-width:0}
.wk-tasks{margin:0;padding:0;list-style:none;border:.5px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-alias-bg-base);overflow:hidden}
.wk-task{display:flex;flex-direction:column;gap:4px;padding:9px 12px;border-bottom:.5px solid var(--dsw-alias-border-l2)}
.wk-task:last-child{border-bottom:0}
.wk-taskTop{display:flex;align-items:flex-start;gap:8px}
.wk-taskId{flex:none;font-size:12px;line-height:22px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-tertiary)}
.wk-taskTitle{flex:1;min-width:0;padding:0;border:0;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
@media (hover:hover){.wk-taskTitle:hover{color:var(--dsw-alias-state-business-primary)}}
.wk-taskMeta{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.wk-mono{font-family:var(--ds-font-family-code,ui-monospace,monospace);font-size:12px}
.wk-taskNone{color:var(--dsw-alias-state-error-primary)}
.wk-taskHeld{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;font-size:13px;line-height:20px;color:var(--dsw-alias-state-warn-primary)}
.wk-taskHeld>span{flex:1;min-width:12ch}
.wk-taskMore{display:grid;grid-template-columns:auto 1fr;gap:2px 12px;margin:4px 0 0;font-size:13px;line-height:20px}
.wk-taskMore dt{color:var(--dsw-alias-label-tertiary)}
.wk-taskMore dd{min-width:0;margin:0;white-space:pre-wrap}
.wk-feed{display:flex;flex-direction:column;gap:10px}
.wk-feedWho{display:inline-flex;flex-wrap:wrap;align-items:center;gap:6px}
.wk-fold{display:block;width:100%;padding:0;border:0;background:none;color:inherit;font:inherit;text-align:left;white-space:pre-wrap;cursor:pointer}
.wk-fold:not([data-open]){display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden}
.wk-say{margin-top:10px}
.wk-startList{display:flex;flex-direction:column;gap:4px;margin-bottom:12px}
.wk-startRow{display:flex;flex-direction:column;min-width:0;padding:8px 10px;border:.5px solid var(--dsw-alias-border-l2);border-radius:10px;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer;transition:background-color .12s,transform .12s}
@media (hover:hover){.wk-startRow:hover{background:var(--dsw-alias-interactive-bg-hover)}}
.wk-startRow:active{transform:scale(.985)}
.wk-projects[data-solo] .wk-pjList{display:none}
.wk-projects[data-solo] .wk-pj{grid-template-columns:minmax(0,1fr)}
.wk-pjGraph{min-width:0;margin-bottom:20px}
.wk-g{position:relative;min-width:0}
.wk-g>svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none}
.wk-gEdge{fill:none;stroke:var(--dsw-alias-label-tertiary);stroke-opacity:.55;stroke-width:1.2;transition:stroke-opacity .2s}
.wk-gEdge[data-tone=wait]{stroke:var(--dsw-alias-state-warn-primary);stroke-opacity:.9;stroke-dasharray:4 4}
.wk-gEdge[data-tone=dash]{stroke-dasharray:4 4}
.wk-gEdge[data-tone=warn]{stroke:var(--dsw-alias-state-warn-primary);stroke-opacity:.9}
.wk-gEdge[data-hot]{stroke:var(--dsw-alias-state-business-primary);stroke-opacity:1;stroke-width:1.8}
.wk-gArrow{fill:var(--dsw-alias-state-warn-primary)}
.wk-gFly{position:absolute;left:0;top:0;width:8px;height:8px;margin:-4px 0 0 -4px;border-radius:50%;background:var(--dsw-alias-state-business-primary);box-shadow:0 0 0 4px color-mix(in srgb,var(--dsw-alias-state-business-primary) 22%,transparent);pointer-events:none;offset-rotate:0deg;animation:wk-fly .9s cubic-bezier(.2,.7,.2,1) both}
@keyframes wk-fly{from{offset-distance:0%;opacity:1}85%{opacity:1}to{offset-distance:100%;opacity:0}}
.wk-gNode{position:absolute;box-sizing:border-box;min-width:0}
.wk-gBox{display:flex;flex-direction:column;justify-content:center;gap:1px;padding:4px 10px;border:.5px solid var(--dsw-alias-border-l3);border-radius:10px;background:var(--dsw-alias-bg-base);color:inherit;font:inherit;font-size:13px;line-height:18px;text-align:left;overflow:hidden;cursor:pointer;transition:border-color .12s,box-shadow .12s,transform .12s,opacity .2s}
@media (hover:hover){.wk-gBox:hover{border-color:var(--dsw-alias-label-tertiary)}}
.wk-gBox:active{transform:scale(.985)}
.wk-gBox[aria-pressed=true],.wk-gBox[data-hot]{border-color:var(--dsw-alias-state-business-primary);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsw-alias-state-business-primary) 22%,transparent)}
.wk-gBox[data-kind=said]{justify-content:flex-start;padding-top:6px;border-color:transparent;border-radius:12px;background:var(--dsw-alias-interactive-bg-hover)}
.wk-gBox[data-kind=told]{border-color:transparent;border-radius:12px;background:var(--dsw-alias-interactive-bg-hover)}
.wk-gBox[data-kind=fold]{box-shadow:3px 3px 0 -.5px var(--dsw-alias-bg-base),3px 3px 0 0 var(--dsw-alias-border-l3)}
.wk-gLine{display:flex;align-items:center;gap:6px;min-width:0;white-space:nowrap}
.wk-gLine>.wk-gText{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis}
.wk-gLine[data-sub]{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);overflow:hidden}
.wk-gLine b{font-weight:500;color:var(--dsw-alias-label-primary)}
.wk-gClamp{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:12px;line-height:16px;white-space:normal}
.wk-gLead{display:flex;align-items:center;justify-content:center;padding:0;border:0;background:none;color:#fff;cursor:pointer}
.wk-gLead>span{display:flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:7px;background:var(--dsw-alias-state-business-primary);transition:transform .12s}
.wk-gLead:active>span{transform:scale(.9)}
.wk-gAtt{display:flex;align-items:center;gap:6px}
.wk-gAtt>.wk-chip{flex:1 1 auto;min-width:0;background:var(--dsw-alias-bg-base)}
.wk-gAtt>.wk-chip>span:last-child{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wk-gAtt>.wk-taskNone{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px}
.wk-gGhost{display:flex;align-items:center;gap:6px;padding:0 10px;border:.5px dashed var(--dsw-alias-border-l3);border-radius:13px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);white-space:nowrap;overflow:hidden}
.wk-gGhost>span{min-width:0;overflow:hidden;text-overflow:ellipsis}
.wk-gStand{display:flex;align-items:center;gap:6px;font-size:12px;line-height:16px;color:var(--dsw-alias-label-secondary);overflow:hidden}
.wk-gStand[data-tone=warn]{color:var(--dsw-alias-state-warn-primary)}
.wk-gStand[data-tone=bad]{color:var(--dsw-alias-state-error-primary)}
.wk-gStand>span:not(.wk-dot){min-width:0;overflow:hidden}
.wk-gStand[data-lines="1"]>span:not(.wk-dot){white-space:nowrap;text-overflow:ellipsis}
.wk-gStand[data-lines="2"]>span:not(.wk-dot){display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.wk-gNode[data-later]{opacity:.18}
.wk-rp{position:sticky;bottom:0;z-index:1;display:flex;align-items:center;gap:10px;margin-top:10px;padding:6px 10px;border:.5px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-alias-bg-layer-1)}
.wk-rpTrack{position:relative;flex:1;min-width:60px;height:28px}
.wk-rpTicks{position:absolute;inset:0 7px;pointer-events:none}
.wk-rpTicks>i{position:absolute;top:9px;width:2px;height:10px;margin-left:-1px;border-radius:1px;background:var(--dsw-alias-label-tertiary);opacity:.45}
.wk-rpTicks>i[data-tone=said]{top:7px;height:14px;background:var(--dsw-alias-label-primary);opacity:.9}
.wk-rpTicks>i[data-tone=warn]{background:var(--dsw-alias-state-warn-primary);opacity:1}
.wk-rpTicks>i[data-tone=ok]{background:var(--dsw-alias-state-success-primary);opacity:1}
.wk-rpTicks>i[data-tone=bad]{background:var(--dsw-alias-state-error-primary);opacity:1}
.wk-rpTicks>i[data-tone=accent]{background:var(--dsw-alias-state-business-primary);opacity:1}
.wk-rpTrack>input{position:absolute;inset:0;width:100%;height:100%;margin:0;padding:0;-webkit-appearance:none;appearance:none;background:none;cursor:pointer}
.wk-rpTrack>input::-webkit-slider-runnable-track{height:28px;background:none}
.wk-rpTrack>input::-moz-range-track{height:28px;background:none}
.wk-rpTrack>input::-webkit-slider-thumb{-webkit-appearance:none;width:14px;height:14px;margin-top:7px;border:0;border-radius:50%;background:var(--dsw-alias-state-business-primary);box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-state-business-primary) 22%,transparent)}
.wk-rpTrack>input::-moz-range-thumb{width:14px;height:14px;border:0;border-radius:50%;background:var(--dsw-alias-state-business-primary)}
.wk-rpTrack:before{content:'';position:absolute;left:7px;right:7px;top:13.5px;height:1px;background:var(--dsw-alias-border-l3)}
.wk-rpCap{flex:0 1 46%;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.wk-gPicked{margin-top:10px}
.wk-rowMark{display:inline-flex;align-items:center;height:16px;padding:0 5px;border-radius:5px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary);font-size:10px;font-weight:600;line-height:16px;white-space:nowrap}
.wk-rowMark[data-lead]{padding:0 3px;background:var(--dsw-alias-state-business-primary);color:#fff}
.wk-rowNote{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
/* Chrome is not selectable; titles, steps and message text are. */
.wk-h,.wk-askTop,.wk-counts,.wk-pjName,.wk-path,.wk-taskId,.wk-taskMeta,.wk-taskMore dt,.wk-feedWho,.wk-rowMark,.wk-rowNote,.wk-startRow,.wk-gLine[data-sub],.wk-gGhost,.wk-gStand,.wk-rp{-webkit-user-select:none;user-select:none}
.wk-columnHead,.wk-liveItem,.wk-cardTop,.wk-cardMeta,.wk-n,.wk-section,.wk-facts dt,.wk-chip,.wk-tabCount,.wk-badge,.wk-sideIcon,.wk-who,.wk-jumps,.wk-listTools,.wk-canvasToggle,.wk-target,.wk-roomNumber{-webkit-user-select:none;user-select:none}
.wk-card img,.wk-page svg{-webkit-user-drag:none}
@media (width<=760px){
.wk-head{padding:16px 12px 8px}
.wk-board{padding:0 12px 32px}
.wk-liveSession>span:last-child{max-width:22ch}
.wk-chats{grid-template-columns:minmax(0,1fr)}
.wk-chats[data-open] .wk-list{display:none}
.wk-chats:not([data-open]) .wk-room{display:none}
.wk-list{border-right:0}
.wk-roomHead{padding:10px 12px}
.wk-canvasBody{max-height:24vh}
.wk-jumps{right:12px}
.wk-projects{padding:0 12px 32px}
.wk-pj,.wk-pjCols{grid-template-columns:minmax(0,1fr)}
.wk-projects[data-open] .wk-pjList,.wk-projects[data-open]>.wk-askStrip{display:none}
.wk-pjHead{position:sticky;top:0;z-index:1;padding:8px 0;margin-bottom:4px;background:var(--dsw-alias-bg-base)}
.wk-pjCol>.wk-h{display:none}
.wk-rp{flex-wrap:wrap;gap:4px 10px}
.wk-rpCap{order:3;flex:1 0 100%}
}
@media (width<=760px),(pointer:coarse){.wk-page button:not(.wk-card):not(.uk-convo):not(.wk-step):not(.wk-who):not(.wk-taskTitle):not(.wk-fold):not(.wk-gBox):not(.wk-gLead),.wk-chip{min-height:40px}.wk-taskTitle,.wk-fold{min-height:28px}.wk-liveItem{min-height:40px}.wk-liveSession,.wk-liveIssue{min-height:38px}.wk-who{min-height:28px}.wk-chip{padding:0 12px}}
@media (prefers-reduced-motion:reduce){.wk-gFly{display:none}.wk-card,.wk-chip,.wk-column,.wk-pjRow,.wk-pjOpen,.wk-startRow,.wk-gBox,.wk-gEdge{transition:none}.wk-card:active,.wk-chip:active,.wk-pjOpen:active,.wk-startRow:active{transform:none}}
`

    const shared = { kit: null, workspace: null, mentions: 0, questions: 0, roles: [], coreOn: false, t: null, selectPanel: null, linked: null, version: 0, liveVersion: 0 }
    const listeners = new Set()
    const emit = () => { for (const listener of listeners) listener() }
    const subscribe = listener => { listeners.add(listener); return () => listeners.delete(listener) }
    const useShared = select => useSyncExternalStore(subscribe, () => select(shared))

    async function call(path, value) {
      const init = value === undefined
        ? { credentials: 'same-origin', headers: { accept: 'application/json' } }
        : { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(value) }
      const response = await fetch(api(path), init)
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error || `HTTP ${response.status}`)
      return body
    }

    async function refreshBadge() {
      try {
        const { mentions, questions = 0, roles = [], core = false } = await call('summary')
        const sameRoles = JSON.stringify(roles) === JSON.stringify(shared.roles)
        if (mentions === shared.mentions && questions === shared.questions && core === shared.coreOn && sameRoles) return
        Object.assign(shared, { mentions, questions, coreOn: core, roles: sameRoles ? shared.roles : roles })
        emit()
      } catch {
      }
    }
    const changed = notice => {
      shared.liveVersion += 1
      if (notice?.what !== 'live') { shared.version += 1; refreshBadge() }
      emit()
    }

    function useNarrow() {
      const query = '(max-width: 760px)'
      const [narrow, setNarrow] = useState(() => window.matchMedia?.(query).matches ?? false)
      useEffect(() => {
        const list = window.matchMedia?.(query)
        if (!list) return undefined
        const on = () => setNarrow(list.matches)
        list.addEventListener('change', on)
        return () => list.removeEventListener('change', on)
      }, [])
      return narrow
    }

    const openSession = id => { if (id && shared.workspace) shared.workspace.openSession(id) }

    function SessionChip({ person, t }) {
      if (!person) return null
      const title = person.title && person.title !== person.label ? `${person.label} · ${person.title}` : person.label
      return h('button', {
        type: 'button', className: 'wk-chip', title: t('openSession', { name: title }), 'aria-label': t('openSession', { name: title }),
        onClick: () => openSession(person.id), disabled: !person.id || !shared.workspace,
      }, person.dot && h(StateDot, { state: person.dot }), h('span', null, person.label))
    }

    function Card({ room, kit, t, worker, onOpen }) {
      const today = room.next && room.next <= new Date().toISOString().slice(0, 10)
      return h('button', { type: 'button', className: 'wk-card', onClick: () => onOpen(room.id), 'data-live': worker?.state === 'running' ? 'true' : undefined, 'data-done': room.column === 'done' ? 'true' : undefined },
        h('span', { className: 'wk-cardTop' },
          room.number && h('span', null, `#${room.number}`),
          room.labels.slice(0, 2).map(label => h(Tag, { key: label, tone: 'quiet' }, label)),
          room.column === 'done'
            ? h('span', { className: 'wk-cardWorker' }, h(IconCheckCircleOutlineRegular, { size: 13 }), h(kit.RelativeDay, { date: room.closed }))
            : worker && h('span', { className: 'wk-cardWorker', title: worker.title || undefined }, h(StateDot, { state: worker.state === 'running' ? 'done' : 'idle' }), worker.label),
          (room.unread > 0 || room.mentioned > 0) && h('span', { className: 'wk-badges' },
            room.mentioned > 0 && h('span', { className: 'wk-badge', 'data-alert': 'true' }, '@'),
            room.unread > 0 && h('span', { className: 'wk-badge' }, room.unread))),
        h('span', { className: 'wk-cardTitle' }, room.title),
        room.column !== 'done' && h('span', { className: 'wk-cardMeta' },
          room.next && h('span', { 'data-tone': today || room.overdue ? 'warn' : undefined }, h(kit.Icon, { name: today || room.overdue ? 'calendar-clock' : 'calendar', size: 13 }), h(kit.RelativeDay, { date: room.next })),
          room.count > 0 && h('span', { 'aria-label': t('comments', { n: room.count }) }, h(kit.Icon, { name: 'message-square', size: 13 }), room.count),
          room.points && h('span', { 'data-tone': 'ok' }, h(kit.Icon, { name: 'sparkles', size: 13 }), t('points', { n: room.points }))),
        room.column !== 'done' && room.last && h('span', { className: 'wk-cardLast' }, h('b', null, room.last.who.label), ' ', room.last.text))
    }

    function Column({ id, rooms, kit, t, workers, onOpen, flash, doneDays }) {
      const [all, setAll] = useState(false)
      const shown = all ? rooms : rooms.slice(0, SHOWN[id])
      return h('section', { className: 'wk-column', id: `wk-col-${id}`, 'data-flash': flash ? 'true' : undefined, 'aria-label': t(`column.${id}`, { n: doneDays }) },
        h('div', { className: 'wk-columnHead' }, h('span', { className: 'wk-dot', style: { background: kit.toneColor(TONE[id]) } }), t(`column.${id}`, { n: doneDays }), h('span', { className: 'wk-n', 'data-tone': id === 'needs-owner' && rooms.length > 0 ? 'warn' : undefined }, rooms.length)),
        shown.map(room => h(Card, { key: room.id, room, kit, t, worker: workers[room.assignee], onOpen })),
        rooms.length > shown.length && h(Button, { variant: 'ghost', size: 'sm', className: 'wk-more', onClick: () => setAll(true) }, t('more', { n: rooms.length - shown.length })),
        all && rooms.length > SHOWN[id] && h(Button, { variant: 'ghost', size: 'sm', className: 'wk-more', onClick: () => setAll(false) }, t('less')))
    }

    function LiveStrip({ kit, t, onOpen }) {
      const version = useShared(s => s.liveVersion)
      const [rows, setRows] = useState(null)
      useEffect(() => {
        let live = true
        call('live').then(body => { if (live) setRows(body.sessions) }, () => { if (live) setRows(null) })
        return () => { live = false }
      }, [version])
      if (rows === null) return null
      return h('section', { className: 'wk-live', 'aria-label': t('live.title') },
        h('div', { className: 'wk-columnHead' }, h('span', { className: 'wk-dot', style: { background: kit.toneColor('ok') } }), t('live.title'), h('span', { className: 'wk-n' }, rows.length)),
        rows.length === 0
          ? h('p', { className: 'wk-note' }, t('live.empty'))
          : h('div', { className: 'wk-liveList', role: 'list' }, rows.map(row => {
            const first = row.issues[0]
            return h('div', { key: row.id, className: 'wk-liveItem', role: 'listitem', 'data-orphan': row.orphan ? 'true' : undefined },
              h('button', {
                type: 'button', className: 'wk-liveSession', title: t('openSession', { name: [...new Set([row.label, row.title, row.parent].filter(Boolean))].join(' · ') }),
                onClick: () => openSession(row.id), disabled: !shared.workspace,
              }, h(StateDot, { state: 'ongoing' }), h('span', null, row.ambiguous && row.parent ? `${row.title} · ${row.parent}` : row.title)),
              first
                ? h('button', {
                  type: 'button', className: 'wk-liveIssue', title: row.issues.map(issue => `#${issue.number} ${issue.title}`).join('\n'),
                  onClick: () => onOpen(String(first.number)),
                }, `#${first.number}`, row.issues.length > 1 && ` +${row.issues.length - 1}`)
                : row.orphan && h(Tag, { tone: 'warning' }, t('live.noIssue')))
          })))
    }

    function BoardView({ data, kit, t, onOpen, focusColumn }) {
      const narrow = useNarrow()
      const byColumn = useMemo(() => {
        const out = Object.fromEntries(data.columns.map(id => [id, []]))
        for (const room of data.rooms) out[room.column]?.push(room)
        out.done = data.done
        for (const id of ['needs-owner', 'doing', 'waiting']) out[id].sort((a, b) => String(a.next ?? '9').localeCompare(String(b.next ?? '9')))
        return out
      }, [data])
      const [column, setColumn] = useState(focusColumn ?? 'doing')
      const [flash, setFlash] = useState(focusColumn ?? null)
      useEffect(() => {
        if (!focusColumn) return undefined
        setColumn(focusColumn)
        setFlash(focusColumn)
        document.getElementById(`wk-col-${focusColumn}`)?.scrollIntoView({ block: 'nearest', inline: 'center' })
        const timer = setTimeout(() => setFlash(null), 1600)
        return () => clearTimeout(timer)
      }, [focusColumn])
      const doneDays = data.doneDays ?? 7
      if (data.rooms.length === 0 && data.done.length === 0) return h('p', { className: 'wk-empty' }, t('empty.board'))
      const columns = narrow ? [column] : data.columns
      return h('div', { className: 'wk-board' },
        data.me.level === 'all' && h(LiveStrip, { kit, t, onOpen }),
        narrow && h('div', { className: 'wk-switch' }, h(SegmentedControl, {
          id: 'wk-columns', value: column, label: t('columns'), onChange: setColumn,
          options: data.columns.map(id => ({ value: id, label: `${t(`column.${id}`, { n: doneDays }).split(',')[0]} ${byColumn[id].length}` })),
        })),
        h('div', { className: 'wk-columns' }, columns.map(id => h(Column, { key: id, id, rooms: byColumn[id], kit, t, workers: data.workers, onOpen, flash: flash === id, doneDays }))))
    }

    function roomTile(kit, room) {
      if (room.kind === 'topic') return h(kit.Tile, { icon: 'hash', tone: 'muted', size: 40 })
      if (room.kind === 'room') return h(kit.Tile, { icon: 'bot', tone: room.archived ? 'muted' : 'accent', size: 40 })
      const [icon, tone] = TILE[room.column] ?? TILE.waiting
      return h(kit.Tile, { icon, tone, size: 40 })
    }

    function RoomRow({ room, kit, t, workers, active, onOpen }) {
      const worker = workers?.[room.assignee]
      const preview = room.closed ? room.outcome : room.last ? `${room.last.who.label}: ${room.last.text}` : ''
      return h(kit.ConversationRow, {
        icon: roomTile(kit, room),
        title: room.general ? t('general') : room.number ? `#${room.number} ${room.title}` : room.title,
        dot: worker?.state === 'running' || room.state === 'running' ? h(StateDot, { state: 'done' }) : null,
        preview,
        time: room.latest ? h(kit.TimeAgo, { at: room.latest }) : null,
        unread: room.unread ?? 0,
        mention: room.mentioned > 0,
        active,
        onClick: () => onOpen(room.id),
      })
    }

    function ChatList({ data, kit, t, open, onOpen }) {
      const [filter, setFilter] = useState('all')
      const [archive, setArchive] = useState(null)
      const [showArchive, setShowArchive] = useState(false)
      useEffect(() => {
        if (!showArchive || archive !== null) return
        call('archived').then(body => setArchive(body.rooms), () => setArchive([]))
      }, [showArchive, archive])
      const topics = data.chats.filter(room => room.kind === 'topic')
      const chats = filter === 'mentions' ? data.chats.filter(room => room.mentioned > 0) : filter === 'topics' ? topics : data.chats
      const general = data.general && (filter !== 'mentions' || data.general.mentioned > 0) ? data.general : null
      return h('div', { className: 'wk-list' },
        h('div', { className: 'wk-listTools', role: 'group', 'aria-label': t('filters') },
          h(Pill, { active: filter === 'all', 'aria-pressed': filter === 'all', onClick: () => setFilter('all') }, t('filter.all')),
          topics.length > 0 && h(Pill, { active: filter === 'topics', 'aria-pressed': filter === 'topics', onClick: () => setFilter('topics') }, t('filter.topics'), h('span', { className: 'wk-tabCount' }, topics.length)),
          h(Pill, { active: filter === 'mentions', 'aria-pressed': filter === 'mentions', onClick: () => setFilter('mentions') }, t('filter.mentions'),
            data.mentions > 0 && h('span', { className: 'wk-tabCount', 'data-alert': 'true' }, data.mentions))),
        h('div', { className: 'wk-listRows' },
          general && h(RoomRow, { room: general, kit, t, active: open === general.id, onOpen }),
          chats.map(room => h(RoomRow, { key: room.id, room, kit, t, workers: data.workers, active: open === room.id, onOpen })),
          filter === 'mentions' && chats.length === 0 && !general && h('p', { className: 'wk-empty' }, t('empty.mentions')),
          filter === 'all' && data.archived > 0 && h('button', { type: 'button', className: 'wk-section', 'aria-expanded': showArchive, onClick: () => setShowArchive(value => !value) },
            h(showArchive ? IconChevronDownOutlineRegular : IconChevronRightOutlineRegular, { size: 14 }), t('archived'), h('span', { className: 'wk-n' }, data.archived)),
          showArchive && (archive ?? []).map(room => h(RoomRow, { key: room.id, room, kit, t, active: open === room.id, onOpen }))))
    }

    function timeline(room, kit) {
      const rows = [
        ...room.comments.map(comment => ({ type: 'comment', time: comment.time, comment })),
        ...room.milestones.map(milestone => ({ type: 'milestone', time: milestone.time, milestone })),
      ].sort((a, b) => Date.parse(a.time) - Date.parse(b.time))
      const firstUnread = room.comments.find(comment => comment.i >= room.read && !comment.mine)
      const out = []
      let day = ''
      for (const row of rows) {
        const thisDay = new Date(row.time).toDateString()
        if (thisDay !== day) {
          day = thisDay
          out.push({ type: 'day', key: `day-${thisDay}`, time: row.time })
        }
        if (row.type === 'comment' && row.comment === firstUnread) out.push({ type: 'unread', key: 'unread' })
        out.push({ ...row, key: row.type === 'comment' ? `c-${row.comment.i}` : `m-${row.milestone.kind}-${row.milestone.session.id}` })
      }
      return { rows: out, firstUnread }
    }

    function Canvas({ text, t }) {
      const [open, setOpen] = useState(true)
      const labels = useMemo(() => ({ code: { copyLabel: t('copy'), copiedLabel: t('copied') } }), [t])
      return h('section', { className: 'wk-canvas', 'aria-label': t('canvas') },
        h('button', { type: 'button', className: 'wk-canvasToggle', 'aria-expanded': open, onClick: () => setOpen(value => !value) },
          h(open ? IconChevronDownOutlineRegular : IconChevronRightOutlineRegular, { size: 14 }), t('canvas')),
        open && h('div', { className: 'wk-canvasBody' }, h(MarkdownText, { text, labels, variant: 'compact' })))
    }

    const labelsOf = people => [...new Set(people.map(person => person.label))].join(', ')

    function targetsOf(room, draft, kit) {
      const byToken = new Map(room.candidates.flatMap(candidate => [candidate.token, ...(candidate.aliases ?? [])].map(token => [token.toLowerCase(), candidate])))
      const named = kit.mentionsIn(draft)
      if (named.includes('all')) return { all: true, targets: room.sessions, plain: false }
      const asked = named.map(token => byToken.get(token) ?? { token, label: token, kind: 'unknown' })
      if (room.room.kind === 'room') return { targets: [...room.defaultTo, ...asked], plain: false }
      return named.length > 0 ? { targets: asked, plain: false } : { targets: room.defaultTo, plain: true }
    }

    function TargetNotes({ room, draft, kit, t }) {
      const { targets, plain } = targetsOf(room, draft, kit)
      const sleeping = standing => targets.filter(target => target.standing === standing)
      const archived = sleeping('archived')
      const finished = sleeping('finished')
      return h(Fragment, null,
        plain && room.skipped.length > 0 && h('p', { className: 'wk-target', 'data-tone': 'warn' }, t('target.skipped', { names: labelsOf(room.skipped) })),
        plain && room.fallback && h('p', { className: 'wk-target' }, t('target.fallback', { name: labelsOf(room.defaultTo) })),
        targets.length === 0 && h('p', { className: 'wk-target', 'data-tone': 'warn' }, t('target.nobody')),
        archived.length > 0 && h('p', { className: 'wk-target', 'data-tone': 'warn' }, t('target.archived', { names: labelsOf(archived) })),
        finished.length > 0 && h('p', { className: 'wk-target', 'data-tone': 'warn' }, t('target.finished', { names: labelsOf(finished) })))
    }

    function Receipt({ sent, t }) {
      if (sent.deliveries === null) return h('p', { className: 'wk-target', role: 'status' }, t('sent.unknown'))
      const of = (...status) => sent.deliveries.filter(row => status.includes(row.status))
      const names = rows => labelsOf(rows.map(row => row.who))
      const reached = of('delivered')
      const queued = of('queued')
      const waiting = of('waiting')
      const failed = of('failed', 'unsupported')
      return h('div', { role: 'status' },
        reached.length > 0 && h('p', { className: 'wk-target' }, t('sent.delivered', { names: names(reached) })),
        queued.length > 0 && h('p', { className: 'wk-target' }, t('sent.queued', { names: names(queued) })),
        waiting.length > 0 && h('p', { className: 'wk-target', 'data-tone': 'warn' }, t('sent.waiting', { names: names(waiting) })),
        failed.map(row => h('p', { key: row.who.ref, className: 'wk-target', 'data-tone': 'warn' }, t('sent.failed', { name: row.who.label, detail: row.detail ?? '' }))),
        sent.deliveries.length === 0 && h('p', { className: 'wk-target', 'data-tone': sent.people.length === 0 ? 'warn' : undefined }, t('sent.nobody')))
    }

    function RoomView({ id, data, kit, t, onBack, showBack }) {
      const version = useShared(s => s.version)
      const [room, setRoom] = useState(null)
      const [error, setError] = useState(null)
      const [draft, setDraft] = useState('')
      const [sending, setSending] = useState(false)
      const [sendError, setSendError] = useState(null)
      const [sent, setSent] = useState(null)
      const [stepOpen, setStepOpen] = useState(false)
      const [atBottom, setAtBottom] = useState(true)
      const scroller = useRef(null)
      const placed = useRef(null)
      const drafts = useRef(new Map())

      useEffect(() => {
        let live = true
        call(`room?id=${encodeURIComponent(id)}`).then(body => { if (live) { setRoom(body); setError(null) } }, reason => { if (live) setError(reason.message) })
        return () => { live = false }
      }, [id, version])
      useEffect(() => {
        setDraft(drafts.current.get(id) ?? '')
        setStepOpen(false)
        setSent(null)
        placed.current = null
        setRoom(null)
      }, [id])

      const markRead = useCallback(() => {
        if (room && room.comments.length > room.read) call('read', { id, count: room.comments.length }).then(refreshBadge, () => {})
      }, [room, id])

      useEffect(() => {
        const el = scroller.current
        if (!el || !room) return
        if (placed.current !== id) {
          placed.current = id
          requestAnimationFrame(() => {
            const line = el.querySelector('[data-unread-line]')
            if (line) line.scrollIntoView({ block: 'start' })
            else el.scrollTop = el.scrollHeight
            const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 48
            setAtBottom(bottom)
            if (bottom) markRead()
          })
        } else if (atBottom) {
          requestAnimationFrame(() => { el.scrollTop = el.scrollHeight })
          markRead()
        }
      }, [room])

      const onScroll = () => {
        const el = scroller.current
        if (!el) return
        const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 48
        if (bottom !== atBottom) setAtBottom(bottom)
        if (bottom) markRead()
      }

      if (error) return h('div', { className: 'wk-room' }, showBack && h(Button, { variant: 'ghost', size: 'sm', onClick: onBack }, h(IconChevronLeftOutlineRegular, { size: 16 }), t('back')), h('p', { className: 'wk-error', role: 'alert' }, t('error', { message: error })))
      if (!room) return h('div', { className: 'wk-room' }, showBack && h('div', { className: 'wk-roomHead' }, h(Button, { variant: 'ghost', size: 'sm', 'aria-label': t('back'), onClick: onBack }, h(IconChevronLeftOutlineRegular, { size: 18 }))), h('p', { className: 'wk-empty', role: 'status' }, t('loading')))

      const me = [data.me.person, data.me.name].filter(Boolean)
      const info = room.room
      const { rows, firstUnread } = timeline(room, kit)
      const unreadMention = room.comments.find(comment => comment.i >= room.read && comment.me)
      const title = info.general ? t('general') : info.title
      const targets = targetsOf(room, draft, kit)
      const to = targets.all ? t('everyone') : labelsOf(targets.targets)
      const send = async () => {
        setSending(true)
        setSendError(null)
        try {
          setSent(await call('post', { id, text: draft }))
          setDraft('')
          drafts.current.delete(id)
          setAtBottom(true)
          changed()
        } catch (reason) {
          setSendError(t('sendFailed', { message: reason.message }))
        } finally {
          setSending(false)
        }
      }
      const jump = target => target?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })

      return h('div', { className: 'wk-room' },
        h('header', { className: 'wk-roomHead' },
          h('div', { className: 'wk-roomTitle' },
            showBack && h(Button, { variant: 'ghost', size: 'sm', 'aria-label': t('back'), onClick: onBack }, h(IconChevronLeftOutlineRegular, { size: 18 })),
            info.number && !info.general && h('span', { className: 'wk-roomNumber' }, `#${info.number}`),
            h('h2', null, title),
            info.status && !info.general && h(Tag, { tone: TAG[info.status] ?? 'neutral' }, t(`status.${info.status}`))),
          info.canvas && h(Canvas, { key: id, text: info.canvas, t }),
          !info.general && h('dl', { className: 'wk-facts' },
            h('dt', null, t(info.kind === 'room' ? 'field.session' : info.kind === 'topic' ? 'field.participants' : 'field.assignee')),
            h('dd', null, (() => {
              const others = room.sessions.filter(row => row.id !== room.assignee?.id && (info.kind === 'topic' || row.state !== 'stored'))
              if (!room.assignee && others.length === 0) return h('span', { className: 'wk-n' }, t('nobody'))
              return [room.assignee && h(SessionChip, { key: 'assignee', person: room.assignee, t }), ...others.map(row => h(SessionChip, { key: row.id, person: row, t }))]
            })()),
            info.next && h(Fragment, null, h('dt', null, t('field.next')), h('dd', null, h(kit.Icon, { name: 'calendar', size: 13 }), h(kit.RelativeDay, { date: info.next }))),
            info.step && h(Fragment, null, h('dt', null, t('field.step')),
              h('dd', null, h('button', { type: 'button', className: 'wk-step', 'data-open': stepOpen ? 'true' : undefined, 'aria-expanded': stepOpen, onClick: () => setStepOpen(value => !value) }, info.step))),
          )),
        h('div', { className: 'wk-timeline', ref: scroller, onScroll, role: 'log', 'aria-live': 'polite' },
          rows.length === 0 && h('p', { className: 'wk-empty' }, t('empty.chat')),
          rows.map(row => {
            if (row.type === 'day') return h(kit.ChatDivider, { key: row.key }, h(kit.DayLabel, { at: row.time }))
            if (row.type === 'unread') return h('div', { key: row.key, 'data-unread-line': 'true' }, h(kit.ChatDivider, { tone: 'accent' }, t('newCount', { n: room.comments.filter(c => c.i >= room.read && !c.mine).length })))
            if (row.type === 'milestone') {
              const m = row.milestone
              return h(kit.ChatBubble, { key: row.key, folded: true, time: m.time },
                h('span', { className: 'wk-milestone' },
                  h(kit.Icon, { name: m.kind === 'started' ? 'play' : 'circle-check', size: 13 }),
                  h(SessionChip, { person: { ...m.who, ...m.session, dot: m.session.dot }, t }),
                  h('span', null, m.kind === 'started' ? `${t('started')}${m.session.title && m.session.title !== m.who.label ? ` · ${m.session.title}` : ''}` : `${t('finished')}: ${m.text}`)))
            }
            const c = row.comment
            const author = c.mine ? null : h('button', {
              type: 'button', className: 'wk-who', disabled: c.who.kind === 'person' || !c.who.id,
              onClick: () => openSession(c.who.id), title: c.who.kind !== 'person' && c.who.id ? t('openSession', { name: c.who.label }) : undefined,
            }, c.who.kind !== 'person' && h(kit.Icon, { name: c.who.kind === 'assistant' ? 'sparkles' : 'bot', size: 13 }), c.who.label)
            return h(kit.ChatBubble, { key: row.key, id: `wk-c-${c.i}`, side: c.mine ? 'end' : 'start', author, time: c.time, highlight: c.me },
              h(kit.MentionText, { text: c.text, me }))
          })),
        (!atBottom || unreadMention) && h('div', { className: 'wk-jumps' },
          unreadMention && h(Button, { variant: 'outline', size: 'sm', onClick: () => jump(document.getElementById(`wk-c-${unreadMention.i}`)) }, '@ ', t('jumpMention')),
          !atBottom && h(Button, { variant: 'outline', size: 'sm', onClick: () => { const el = scroller.current; if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }) } }, h(IconChevronDownOutlineRegular, { size: 14 }), t('jumpLatest'))),
        h('div', { className: 'wk-dock' },
          info.closed ? h('p', { className: 'wk-note' }, t('closedNote', { date: info.closed, outcome: info.outcome || '' }))
            : !room.canPost ? h('p', { className: 'wk-note' }, t('readOnly'))
              : [sent && draft === '' ? h(Receipt, { key: 'receipt', sent, t }) : h(TargetNotes, { key: 'targets', room, draft, kit, t }), h(kit.Composer, {
                key: 'composer',
                value: draft,
                onChange: value => { setDraft(value); drafts.current.set(id, value) },
                onSend: send,
                candidates: room.candidates,
                recipients: to === '' ? null : `→ ${to}`,
                placeholder: info.general ? t('placeholderGeneral') : t('placeholder', { room: info.number ? `#${info.number}` : title }),
                sending,
                error: sendError,
              })]))
    }

    const shortLanded = landed => landed.split(', ').map(part => (part.includes('@') ? `${part.slice(0, part.indexOf('@'))}@${part.slice(part.indexOf('@') + 1, part.indexOf('@') + 8)}` : part.slice(0, 7))).join(', ')
    const heldOf = (task, t) => (HOLD_CODES.includes(task.hold?.code) ? { text: t(`task.held.${task.hold.code}`), paths: task.hold.paths.join(', ') } : { text: t('task.held', { reason: task.hold?.text ?? task.held }), paths: '' })
    const dotOf = state => (state === 'running' ? 'ongoing' : state === 'idle' ? 'done' : 'idle')
    const dotStyle = (kit, state) => (state === 'done' ? { background: 'none', boxShadow: `inset 0 0 0 1.5px ${kit.toneColor('ok')}` } : { background: kit.toneColor(TASK_TONE[state] ?? 'muted') })

    function StateCounts({ states, kit, t }) {
      const shown = TASK_ORDER.filter(state => states[state] > 0)
      return h('span', { className: 'wk-counts' }, shown.length === 0
        ? t('project.noTasks')
        : shown.map(state => h('span', { key: state }, h('span', { className: 'wk-dot', style: dotStyle(kit, state) }), t(`count.${state}`, { n: states[state] }))))
    }

    function AskCard({ ask, t, cross }) {
      const [draft, setDraft] = useState('')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState(null)
      const send = async text => {
        setBusy(true)
        setError(null)
        try {
          await call('core/answer', { ask: ask.id, text })
          changed()
        } catch (reason) {
          setError(reason.message)
          setBusy(false)
        }
      }
      return h('form', { className: 'wk-ask', onSubmit: event => { event.preventDefault(); if (draft.trim() !== '') send(draft) } },
        h('span', { className: 'wk-askTop' }, cross && h('b', null, ask.projectName), h('span', null, `t${ask.task} ${ask.title}`)),
        h('p', { className: 'wk-askText' }, ask.question),
        ask.options.length > 0 && h('div', { className: 'wk-askOptions' }, ask.options.map(option => h(Button, { key: option, type: 'button', variant: 'outline', size: 'sm', disabled: busy, onClick: () => send(option) }, option))),
        h('div', { className: 'wk-askAnswer' },
          h(Input, { value: draft, onChange: event => setDraft(event.target.value), placeholder: t('ask.answer'), 'aria-label': t('ask.answer'), disabled: busy }),
          h(Button, { type: 'submit', variant: 'primary', size: 'sm', disabled: busy || draft.trim() === '' }, t('ask.send'))),
        error && h('p', { className: 'wk-askError', role: 'alert' }, error))
    }

    function AskStrip({ asks, t, cross }) {
      if (asks.length === 0) return null
      return h('section', { className: 'wk-askStrip', 'aria-label': t('ask.title') },
        h('div', { className: 'wk-h' }, t('ask.title'), h('span', { className: 'wk-n', 'data-tone': 'warn' }, asks.length)),
        h('div', { className: 'wk-asks' }, asks.map(ask => h(AskCard, { key: ask.id, ask, t, cross }))))
    }

    function ProjectList({ core, kit, t, open, onOpen, onStart }) {
      return h('nav', { className: 'wk-pjList', 'aria-label': t('view.projects') },
        h('div', { className: 'wk-h' }, t('view.projects'), h('span', { className: 'wk-n' }, core.projects.length), h('span', { className: 'wk-grow' }),
          h(Button, { variant: 'ghost', size: 'sm', onClick: onStart }, h(IconPlusOutlineRegular, { size: 14 }), t('project.new'))),
        core.projects.length === 0 && h('p', { className: 'wk-note' }, t('empty.projects')),
        core.projects.map(project => h('div', { key: project.id, className: 'wk-pjRow', 'data-active': open === project.id ? 'true' : undefined },
          h('button', { type: 'button', className: 'wk-pjOpen', 'aria-current': open === project.id ? 'true' : undefined, onClick: () => onOpen(project.id) },
            h('span', { className: 'wk-pjName' }, h('span', null, project.name), project.questions > 0 && h('span', { className: 'wk-badge', 'data-alert': 'warn' }, project.questions)),
            h(PathLabel, { path: project.dir, className: 'wk-path' }),
            h(StateCounts, { states: project.states, kit, t })),
          h(Button, {
            variant: 'ghost', size: 'sm', className: 'wk-pjLead', title: t('project.lead'), 'aria-label': `${t('project.lead')}: ${project.name}`,
            onClick: () => openSession(project.lead.id), disabled: !shared.workspace,
          }, h(StateDot, { state: dotOf(project.lead.state) }), h(kit.Icon, { name: 'message-square', size: 14 })))))
    }

    function WorkerChip({ task, attempt, t, state }) {
      const route = attempt.route ?? t('route.lead')
      if (!attempt.session) return h('span', { className: 'wk-taskNone' }, attempt.reason || t('worker.none'))
      const name = attempt.session.title ? `t${task.id} · ${attempt.session.title}` : `t${task.id}`
      return h('button', { type: 'button', className: 'wk-chip', title: t('openSession', { name }), 'aria-label': t('openSession', { name }), onClick: () => openSession(attempt.session.id), disabled: !shared.workspace },
        h(StateDot, { state: state ?? dotOf(attempt.session.state) }), h('span', null, route))
    }

    function TaskRow({ task, kit, t }) {
      const [more, setMore] = useState(false)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState(null)
      const attempts = [...task.attempts].reverse()
      const last = attempts[0]
      const land = async () => {
        setBusy(true)
        setError(null)
        try {
          await call('core/land', { task: task.id })
          changed()
        } catch (reason) {
          setError(reason.message)
        } finally {
          setBusy(false)
        }
      }
      const waits = task.waiting?.task ? t('task.waitsTask', { n: task.waiting.task }) : task.waiting?.width ? t('task.waitsWidth', { n: task.waiting.width }) : null
      return h('li', { className: 'wk-task' },
        h('div', { className: 'wk-taskTop' },
          h('span', { className: 'wk-taskId' }, `t${task.id}`),
          h('button', { type: 'button', className: 'wk-taskTitle', 'aria-expanded': more, onClick: () => setMore(value => !value) }, task.title),
          task.question !== null ? h(Tag, { tone: 'warning' }, t('task.asked')) : h(Tag, { tone: TASK_TAG[task.state] ?? 'neutral' }, t(`task.${task.state}`))),
        h('div', { className: 'wk-taskMeta' },
          h('span', { className: 'wk-mono' }, task.areas.join(', ')),
          attempts.map(attempt => h(WorkerChip, { key: attempt.id, task, attempt, t })),
          last?.check && h(Tag, { tone: last.check.exit === 0 ? 'success' : 'danger' }, t('task.check', { n: last.check.exit })),
          task.landed && h('span', { className: 'wk-mono', title: task.landed }, h(IconBranchOutlineRegular, { size: 12 }), ' ', shortLanded(task.landed)),
          waits && h('span', null, waits),
          task.updated && h(kit.TimeAgo, { at: task.updated })),
        task.state === 'review' && h('div', { className: 'wk-taskHeld' },
          h('span', null, task.held ? heldOf(task, t).text : last?.report === 'issues' ? t('task.issues') : t('task.waitsReview'), task.held && heldOf(task, t).paths !== '' && h('span', { className: 'wk-mono' }, ` ${heldOf(task, t).paths}`)),
          h(Button, { variant: 'outline', size: 'sm', disabled: busy, onClick: land }, t('task.land'))),
        error && h('p', { className: 'wk-askError', role: 'alert' }, error),
        more && h('dl', { className: 'wk-taskMore' },
          h('dt', null, t('task.what')), h('dd', null, task.task),
          h('dt', null, t('task.doneWhen')), h('dd', null, task.doneWhen),
          h('dt', null, t('task.checkCommand')), h('dd', { className: 'wk-mono' }, task.check)))
    }

    function TaskList({ tasks, kit, t }) {
      const [all, setAll] = useState(false)
      const sorted = useMemo(() => [...tasks].sort((a, b) => TASK_ORDER.indexOf(a.state) - TASK_ORDER.indexOf(b.state) || String(b.updated).localeCompare(String(a.updated))), [tasks])
      const open = sorted.filter(task => task.state !== 'done')
      const done = sorted.filter(task => task.state === 'done')
      const shown = all ? done : done.slice(0, DONE_SHOWN)
      if (tasks.length === 0) return h('p', { className: 'wk-note' }, t('empty.tasks'))
      return h(Fragment, null,
        h('ul', { className: 'wk-tasks' }, [...open, ...shown].map(task => h(TaskRow, { key: task.id, task, kit, t }))),
        done.length > DONE_SHOWN && h(Button, { variant: 'ghost', size: 'sm', className: 'wk-more', onClick: () => setAll(value => !value) }, all ? t('less') : t('more', { n: done.length - DONE_SHOWN })))
    }

    function FeedRow({ row, page, me, kit, t }) {
      const [open, setOpen] = useState(false)
      const who = row.who
      const task = who.kind === 'task' ? page.tasks.find(item => item.id === who.task) : null
      const session = who.kind === 'lead' ? page.project.lead : task?.attempts.at(-1)?.session ?? null
      const label = who.kind === 'lead' ? t('who.lead') : who.kind === 'task' ? `t${who.task}` : who.kind === 'program' ? t('who.program') : who.label
      const mine = who.kind === 'person' && row.kind !== 'said' && me.includes(who.label)
      const author = h('span', { className: 'wk-feedWho' },
        !mine && h('button', { type: 'button', className: 'wk-who', disabled: !session?.id || !shared.workspace, onClick: () => openSession(session.id), title: session?.id ? t('openSession', { name: label }) : undefined },
          who.kind !== 'person' && h(kit.Icon, { name: who.kind === 'lead' ? 'crown' : who.kind === 'program' ? 'flag' : 'bot', size: 13 }), label),
        row.kind === 'said' ? h(Tag, { tone: 'outline' }, row.to === 'lead' || row.to === null ? t('post.saidLead') : t('post.saidTask', { n: row.to })) : h(Tag, { tone: POST_TAG[row.kind] ?? 'quiet' }, t(`post.${row.kind}`)),
        row.task !== null && who.kind !== 'task' && h('span', { className: 'wk-n' }, `t${row.task}`))
      const folded = row.kind === 'report' || row.kind === 'notice'
      return h(kit.ChatBubble, { side: mine ? 'end' : 'start', author, time: row.at },
        folded
          ? h('button', { type: 'button', className: 'wk-fold', 'data-open': open ? 'true' : undefined, 'aria-expanded': open, onClick: () => setOpen(value => !value) }, row.text)
          : h(kit.MentionText, { text: row.text, me }))
    }

    function BoardFeed({ page, me, kit, t }) {
      const [all, setAll] = useState(false)
      const [draft, setDraft] = useState('')
      const [sending, setSending] = useState(false)
      const [error, setError] = useState(null)
      const rows = all ? page.feed : page.feed.slice(-FEED_SHOWN)
      const candidates = useMemo(() => [
        { token: 'lead', label: t('who.lead'), kind: 'session', state: dotOf(page.project.lead.state) },
        ...page.tasks.filter(task => task.state === 'running').map(task => ({ token: `t${task.id}`, label: `t${task.id}`, detail: task.title, kind: 'session', state: 'ongoing' })),
      ], [page, t])
      const send = async () => {
        setSending(true)
        setError(null)
        try {
          await call('core/say', { project: page.project.id, text: draft })
          setDraft('')
          changed()
        } catch (reason) {
          setError(t('sendFailed', { message: reason.message }))
        } finally {
          setSending(false)
        }
      }
      let day = ''
      return h(Fragment, null,
        page.feed.length > rows.length && h(Button, { variant: 'ghost', size: 'sm', className: 'wk-more', onClick: () => setAll(true) }, t('feed.earlier', { n: page.feed.length - rows.length })),
        h('div', { className: 'wk-feed', role: 'log', 'aria-live': 'polite' },
          rows.length === 0 && h('p', { className: 'wk-note' }, t('empty.feed')),
          rows.flatMap(row => {
            const thisDay = new Date(row.at).toDateString()
            const divider = thisDay === day ? [] : [h(kit.ChatDivider, { key: `day-${thisDay}` }, h(kit.DayLabel, { at: row.at }))]
            day = thisDay
            return [...divider, h(FeedRow, { key: row.id, row, page, me, kit, t })]
          })),
        h('div', { className: 'wk-say' }, h(kit.Composer, { value: draft, onChange: setDraft, onSend: send, candidates, recipients: null, placeholder: t('feed.placeholder', { project: page.project.name }), sending, error })))
    }

    const clamp = (value, low, high) => Math.max(low, Math.min(high, value))
    const bend = (x1, y1, x2, y2) => { const mid = (x1 + x2) / 2; return `M${x1} ${y1}C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}` }
    const readMode = () => { try { return window.localStorage.getItem(MODE_KEY) === 'graph' ? 'graph' : 'list' } catch { return 'list' } }
    const keepMode = mode => { try { window.localStorage.setItem(MODE_KEY, mode) } catch {} }

    function useWidth() {
      const ref = useRef(null)
      const [width, setWidth] = useState(0)
      useEffect(() => {
        const node = ref.current
        if (!node || typeof ResizeObserver === 'undefined') return undefined
        const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)))
        observer.observe(node)
        setWidth(Math.round(node.getBoundingClientRect().width))
        return () => observer.disconnect()
      }, [])
      return [ref, width]
    }

    function frameOf(page, time) {
      const { lives, overlaps } = page.graph
      const stateAt = id => (lives.tasks[id] ?? []).reduce((state, [at, value]) => (at <= time ? value : state), null)
      const states = new Map(page.tasks.map(task => [task.id, time === null ? task.state : stateAt(task.id)]))
      return new Map(page.tasks.map(task => {
        const state = states.get(task.id)
        const asking = time === null ? task.question !== null : state === 'running' && lives.asks.some(ask => ask.task === task.id && ask.from <= time && (ask.to === null || ask.to > time))
        const attempts = task.attempts
          .filter(attempt => time === null || (lives.attempts[attempt.id]?.[0] ?? Infinity) <= time)
          .map(attempt => ({ ...attempt, over: time === null ? attempt.state !== 'running' : (lives.attempts[attempt.id][1] ?? Infinity) <= time }))
        const clash = time !== null && state === 'queued' ? overlaps.find(([a, b]) => (a === task.id && states.get(b) === 'running') || (b === task.id && states.get(a) === 'running')) : undefined
        const waiting = state !== 'queued' ? null : time === null ? task.waiting : clash ? { task: clash[0] === task.id ? clash[1] : clash[0] } : null
        return [task.id, { state, asking, attempts, waiting }]
      }))
    }

    function standingOf(task, life, t) {
      const last = task.attempts.at(-1)
      if (life.asking) return { tone: 'warn', text: t('graph.asks') }
      if (life.state === 'done') return { tone: 'ok', text: t('graph.inProject'), mono: task.landed ? shortLanded(task.landed) : null }
      if (life.state === 'review') return task.held ? { tone: 'warn', text: heldOf(task, t).text, mono: heldOf(task, t).paths || null } : { tone: 'warn', text: last?.report === 'issues' ? t('task.issues') : t('task.waitsReview') }
      if (life.state === 'failed') return { tone: 'bad', text: last?.check && last.check.exit !== 0 ? t('graph.checkFailed') : last?.reason || t('task.failed') }
      if (life.state === 'blocked') return { tone: 'warn', text: t('graph.blocked') }
      return null
    }

    function graphColumns(width) {
      if (width < GRAPH_WIDE) {
        const task = Math.round((width - 30) * 0.52)
        return { wide: false, said: width, task: [30, task], att: [42 + task, width - 42 - task] }
      }
      const said = clamp(Math.round(width * 0.21), 140, 220)
      const task = clamp(Math.round(width * 0.28), 190, 290)
      const att = clamp(Math.round(width * 0.21), 150, 210)
      const taskX = said + 52
      const attX = taskX + task + 28
      const resX = attX + att + 22
      return { wide: true, said, joint: said + 26, task: [taskX, task], att: [attX, att], res: [resX, width - resX] }
    }

    function placeGraph({ page, frame, time, unfolded, width, touch, t }) {
      const { graph } = page
      const cols = graphColumns(width)
      const { wide } = cols
      const chip = touch ? 40 : 28
      const slot = chip + 6
      const taskH = wide ? 44 : 48
      const [taskX, taskW] = cols.task
      const [attX, attW] = cols.att
      const nodes = []
      const edges = []
      const tasks = new Map(page.tasks.map(task => [task.id, task]))
      const saidOf = new Map(graph.said.map(row => [row.id, row]))
      const told = new Map()
      for (const row of graph.said) if (row.to !== 'lead' && (time === null || row.at <= time)) told.set(row.to.attempt, [...(told.get(row.to.attempt) ?? []), row])
      const seats = new Map()
      const doors = new Map()
      const joints = new Map()
      const pending = []
      const rowOf = task => {
        const life = frame.get(task.id)
        const shown = life.state !== null
        const attempts = shown ? life.attempts : []
        const extra = attempts.reduce((n, attempt) => n + (told.get(attempt.id)?.length ?? 0), 0)
        const stand = shown ? standingOf(task, life, t) : null
        const waits = shown && (life.waiting?.task !== undefined || life.waiting?.width !== undefined) ? life.waiting : null
        const slots = Math.max(1, attempts.length + extra + (waits ? 1 : 0))
        const stack = slots * slot - 6
        return { task, life, shown, attempts, stand, waits, stack, h: Math.max(48, stack + (wide ? 12 : stand ? 28 : 4)) }
      }
      let y = 0
      for (const group of graph.groups) {
        const head = group.source === null ? null : saidOf.get(group.source)
        const later = head !== null && time !== null && head.at > time
        const folded = group.folded && time === null && !unfolded.has(group.source)
        const top = y
        if (!wide && head) {
          nodes.push({ key: `s${head.id}`, kind: 'said', x: 0, y, w: width, h: 48, said: head, later })
          y += 56
        }
        const rows = folded ? [{ fold: true, h: 48 }] : group.tasks.map(id => rowOf(tasks.get(id)))
        if (group.folded && !folded && time === null) rows.push({ less: true, h: 32 })
        if (rows.length === 0) rows.push({ idle: true, h: wide ? 66 : 32 })
        const start = y
        const tops = rows.map(row => { const at = y; y += row.h + 8; return at })
        y = Math.max(y - 8, wide && head ? start + 66 : 0)
        const mid = (start + y) / 2
        const joint = !head ? null : wide ? [cols.joint, mid] : [11, top + 64]
        if (head) {
          joints.set(head.id, joint)
          if (wide) {
            nodes.push({ key: `s${head.id}`, kind: 'said', x: 0, y: mid - 33, w: cols.said, h: 66, said: head, later })
            edges.push({ key: `s${head.id}>`, d: `M${cols.said} ${mid}H${cols.joint - 11}`, later })
          }
          nodes.push({ key: `j${head.id}`, kind: 'lead', x: joint[0] - (wide ? 20 : 16), y: joint[1] - (wide ? 20 : 16), w: wide ? 40 : 32, h: wide ? 40 : 32, later })
        }
        const inbound = (from, rowMid) => (wide ? bend(from[0] + 11, from[1], taskX, rowMid) : `M${from[0]} ${from[1] + 11}V${rowMid - 6}Q${from[0]} ${rowMid} ${from[0] + 6} ${rowMid}H${taskX}`)
        rows.forEach((row, index) => {
          const rowTop = tops[index]
          const rowMid = rowTop + row.h / 2
          if (row.idle) {
            if (!joint || later || page.project.lead.state !== 'running') return
            nodes.push({ key: `i${head.id}`, kind: 'idle', x: taskX, y: rowMid - chip / 2, w: taskW, h: chip })
            edges.push({ key: `i${head.id}<`, d: inbound(joint, rowMid), tone: 'dash' })
            return
          }
          if (row.less) {
            nodes.push({ key: `l${group.source}`, kind: 'less', x: taskX, y: rowTop, w: taskW, h: 32, source: group.source })
            return
          }
          if (row.fold) {
            nodes.push({ key: `f${group.source}`, kind: 'fold', x: taskX, y: rowTop, w: taskW, h: 48, source: group.source, n: group.tasks.length })
            if (joint) edges.push({ key: `f${group.source}<`, d: inbound(joint, rowMid) })
            return
          }
          const { task, life } = row
          nodes.push({ key: `t${task.id}`, kind: 'task', x: taskX, y: rowMid - taskH / 2, w: taskW, h: taskH, task, life, later: !row.shown })
          doors.set(task.id, rowMid)
          if (joint) edges.push({ key: `in:${task.id}`, tag: `in:${task.id}`, d: inbound(joint, rowMid), later: !row.shown })
          let at = wide ? rowMid - row.stack / 2 : rowTop + 2
          let seat = null
          let work = null
          for (const attempt of row.attempts) {
            nodes.push({ key: `a${attempt.id}`, kind: 'attempt', x: attX, y: at, w: attW, h: chip, task, attempt })
            work = { key: `a${attempt.id}<`, d: seat === null ? bend(taskX + taskW, rowMid, attX, at + chip / 2) : `M${attX + 14} ${at - 6}V${at}` }
            edges.push(work)
            seat = { top: at, bottom: at + chip, mid: at + chip / 2 }
            at += slot
            for (const said of told.get(attempt.id) ?? []) {
              nodes.push({ key: `s${said.id}`, kind: 'told', x: attX + 14, y: at, w: attW - 14, h: chip, said })
              edges.push({ key: `s${said.id}<`, d: `M${attX + 7} ${at - 6}V${at + chip / 2}H${attX + 14}` })
              at += slot
            }
          }
          if (work) work.tag = `work:${task.id}`
          if (row.waits) {
            nodes.push({ key: `w${task.id}`, kind: 'ghost', x: attX, y: at, w: attW, h: chip, waiting: row.waits })
            edges.push({ key: `w${task.id}<`, tone: 'dash', d: seat === null ? bend(taskX + taskW, rowMid, attX, at + chip / 2) : `M${attX + 14} ${at - 6}V${at}` })
            if (row.waits.task !== undefined) pending.push({ task: task.id, on: row.waits.task, x: attX + attW / 2, top: at, bottom: at + chip })
            at += slot
          }
          if (seat) seats.set(task.id, seat)
          if (!row.stand || !seat) return
          if (wide) {
            const [resX, resW] = cols.res
            nodes.push({ key: `r${task.id}`, kind: 'stand', x: resX, y: rowMid - 20, w: resW, h: 40, stand: row.stand, lines: 2 })
            edges.push({ key: `out:${task.id}`, tag: `out:${task.id}`, d: bend(attX + attW, seat.mid, resX - 4, rowMid), tone: life.asking ? 'warn' : undefined })
          } else {
            nodes.push({ key: `r${task.id}`, kind: 'stand', x: attX + 4, y: at - 2, w: attW - 4, h: 22, stand: row.stand, lines: 1 })
          }
        })
        y += wide ? 18 : 12
      }
      for (const wait of pending) {
        const seat = seats.get(wait.on)
        if (!seat) continue
        const up = seat.bottom <= wait.top
        edges.push({ key: `wait:${wait.task}`, tone: 'wait', d: `M${wait.x} ${up ? wait.top : wait.bottom}V${up ? seat.bottom + 6 : seat.top - 6}`, arrow: `M${wait.x} ${up ? seat.bottom + 1 : seat.top - 1}l-4 ${up ? 7 : -7}h8z` })
      }
      for (const [source, task] of graph.more) {
        const joint = joints.get(source)
        if (joint && doors.has(task)) edges.push({ key: `more:${source}:${task}`, d: wide ? bend(joint[0] + 11, joint[1], taskX, doors.get(task)) : `M${joint[0]} ${joint[1] + 11}V${doors.get(task)}H${taskX}`, tone: 'dash' })
      }
      return { nodes, edges, wide, height: Math.max(0, y - (wide ? 18 : 12)) }
    }

    function captionOf(step, page, t) {
      const n = step.task
      const row = step.kind === 'post' ? page.feed.find(item => item.id === `p${step.post}`) : null
      const said = step.kind === 'said' ? page.graph.said.find(item => item.id === step.source) : null
      const words = {
        said: () => `${said.to === 'lead' ? t('step.said', { who: said.person }) : t('step.saidTask', { who: said.person, n: said.to.task })}: ${said.text}`,
        dispatch: () => t('step.dispatch', { n, title: page.tasks.find(task => task.id === n)?.title ?? '' }),
        begin: () => t('step.begin', { n }),
        report: () => t('step.report', { n, state: t(`report.${step.state}`) }),
        check: () => t('step.check', { n, code: step.exit }),
        settle: () => t('step.settle', { n, state: t(`task.${step.state}`) }),
        post: () => t('step.post', { who: row?.who.kind === 'lead' ? t('who.lead') : row?.who.kind === 'program' ? t('who.program') : row?.who.kind === 'task' ? `t${row.who.task}` : row?.who.label ?? '', kind: t(`post.${step.what}`), text: (row?.text ?? '').split('\n')[0].slice(0, 160) }),
        ask: () => t('step.ask', { n }),
        answer: () => t('step.answer', { who: step.by, n }),
        accept: () => t('step.accept', { who: step.by, n }),
        requeue: () => t('step.requeue', { n }),
        deliver: () => t('step.deliver', { n }),
      }
      const clock = new Date(step.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      return `${clock} · ${words[step.kind]?.() ?? step.kind}`
    }

    const tickTone = step => (step.kind === 'said' ? 'said' : step.kind === 'ask' ? 'warn' : step.kind === 'settle' || step.kind === 'accept' ? ({ done: 'ok', failed: 'bad', review: 'accent', blocked: 'warn' })[step.state ?? 'done'] : step.kind === 'check' && step.exit !== 0 ? 'bad' : undefined)

    function Replay({ steps, at, playing, caption, t, onAt, onPlay }) {
      const last = steps.length
      return h('div', { className: 'wk-rp' },
        h(Button, { variant: 'outline', size: 'sm', 'aria-label': playing ? t('graph.pause') : t('graph.play'), title: playing ? t('graph.pause') : t('graph.play'), onClick: onPlay }, h(playing ? IconPauseOutlineRegular : IconPlayOutlineRegular, { size: 14 })),
        h('div', { className: 'wk-rpTrack' },
          h('div', { className: 'wk-rpTicks', 'aria-hidden': 'true' }, steps.map((step, index) => h('i', { key: index, 'data-tone': tickTone(step), style: { left: `${last === 1 ? 100 : (index / (last - 1)) * 100}%` } }))),
          h('input', { type: 'range', min: 1, max: last, step: 1, value: at ?? last, 'aria-label': t('graph.handle'), 'aria-valuetext': caption, onChange: event => onAt(Number(event.target.value) >= last ? null : Number(event.target.value)) })),
        h('span', { className: 'wk-rpCap' }, caption),
        at !== null && h(Button, { variant: 'ghost', size: 'sm', onClick: () => onAt(null) }, t('graph.now')))
    }

    function ProjectGraph({ page, me, kit, t, narrow }) {
      const [ref, width] = useWidth()
      const [at, setAt] = useState(null)
      const [playing, setPlaying] = useState(false)
      const [unfolded, setUnfolded] = useState(() => new Set())
      const [picked, setPicked] = useState(null)
      const [fresh, setFresh] = useState({ tags: [], stamp: 0 })
      const { steps } = page.graph
      const seen = useRef(null)
      const touch = narrow || (window.matchMedia?.('(pointer:coarse)').matches ?? false)
      const shownAt = at !== null && at < steps.length ? at : null
      const step = shownAt === null ? null : steps[shownAt - 1]
      const time = step === null ? null : step.at
      const frame = useMemo(() => frameOf(page, time), [page, time])
      const placed = useMemo(() => (width === 0 ? null : placeGraph({ page, frame, time, unfolded, width, touch, t })), [page, frame, time, unfolded, width, touch, t])

      useEffect(() => {
        if (!playing) return undefined
        const timer = setInterval(() => setAt(value => ((value ?? 0) + 1 >= steps.length ? null : (value ?? 0) + 1)), REPLAY_MS)
        return () => clearInterval(timer)
      }, [playing, steps.length])
      useEffect(() => { if (playing && at === null) setPlaying(false) }, [playing, at])
      useEffect(() => {
        const newest = steps.at(-1)?.at ?? 0
        const before = seen.current
        seen.current = newest
        if (before === null || newest <= before) return undefined
        const tags = steps.filter(item => item.at > before && STEP_EDGE[item.kind]).map(item => `${STEP_EDGE[item.kind]}:${item.task}`)
        setFresh({ tags, stamp: newest })
        const timer = setTimeout(() => setFresh({ tags: [], stamp: newest }), 1000)
        return () => clearTimeout(timer)
      }, [steps])

      const hotTag = step && STEP_EDGE[step.kind] ? `${STEP_EDGE[step.kind]}:${step.task}` : null
      const flying = step ? (hotTag ? [hotTag] : []) : fresh.tags
      const caption = step ? captionOf(step, page, t) : t('graph.steps', { n: steps.length })
      const lead = page.project.lead
      const box = node => ({ left: node.x, top: node.y, width: node.w, height: node.h })
      const pick = (kind, id) => setPicked(value => (value?.kind === kind && value.id === id ? null : { kind, id }))
      const fold = (source, open) => setUnfolded(value => { const next = new Set(value); if (open) next.add(source); else next.delete(source); return next })
      const draw = node => {
        const later = node.later ? 'true' : undefined
        if (node.kind === 'said' || node.kind === 'told') {
          const { said } = node
          return h('button', { key: node.key, type: 'button', className: 'wk-gNode wk-gBox', 'data-kind': node.kind, 'data-later': later, 'data-hot': step?.kind === 'said' && step.source === said.id ? 'true' : undefined, 'aria-pressed': picked?.kind === 'said' && picked.id === said.id, style: box(node), onClick: () => pick('said', said.id) },
            node.kind === 'said' && h('span', { className: 'wk-gLine', 'data-sub': 'true' }, h('b', null, said.person), h(kit.TimeAgo, { at: new Date(said.at).toISOString() })),
            node.kind === 'said' && placed.wide ? h('span', { className: 'wk-gClamp' }, said.text) : h('span', { className: 'wk-gLine' }, node.kind === 'told' && h('b', null, said.person), h('span', { className: 'wk-gText' }, said.text)))
        }
        if (node.kind === 'lead') return h('button', { key: node.key, type: 'button', className: 'wk-gNode wk-gLead', 'data-later': later, style: box(node), title: t('project.lead'), 'aria-label': t('project.lead'), disabled: !shared.workspace, onClick: () => openSession(lead.id) }, h('span', null, h(kit.Icon, { name: 'crown', size: 13 })))
        if (node.kind === 'task') {
          const { task, life } = node
          return h('button', { key: node.key, type: 'button', className: 'wk-gNode wk-gBox', 'data-kind': 'task', 'data-later': later, 'data-hot': step?.task === task.id ? 'true' : undefined, 'aria-pressed': picked?.kind === 'task' && picked.id === task.id, style: box(node), onClick: () => pick('task', task.id) },
            h('span', { className: 'wk-gLine' }, h('span', { className: 'wk-taskId' }, `t${task.id}`), h('span', { className: 'wk-gText' }, task.title)),
            h('span', { className: 'wk-gLine', 'data-sub': 'true' },
              life.state !== null && (life.asking ? h(Tag, { tone: 'warning' }, t('task.asked')) : h(Tag, { tone: TASK_TAG[life.state] ?? 'neutral' }, t(`task.${life.state}`))),
              h('span', { className: 'wk-mono wk-gText' }, task.areas.join(', '))))
        }
        if (node.kind === 'fold') return h('button', { key: node.key, type: 'button', className: 'wk-gNode wk-gBox', 'data-kind': 'fold', style: box(node), 'aria-expanded': false, onClick: () => fold(node.source, true) },
          h('span', { className: 'wk-gLine' }, h('span', { className: 'wk-gText' }, t('graph.folded', { n: node.n }))),
          h('span', { className: 'wk-gLine', 'data-sub': 'true' }, h('span', { className: 'wk-dot', style: dotStyle(kit, 'done') }), t('graph.allIn')))
        if (node.kind === 'less') return h('div', { key: node.key, className: 'wk-gNode', style: box(node) }, h(Button, { variant: 'ghost', size: 'sm', 'aria-expanded': true, onClick: () => fold(node.source, false) }, t('less')))
        if (node.kind === 'attempt') return h('div', { key: node.key, className: 'wk-gNode wk-gAtt', style: box(node) },
          h(WorkerChip, { task: node.task, attempt: node.attempt, t, state: time === null ? undefined : node.attempt.over ? 'idle' : 'ongoing' }),
          node.attempt.check && node.attempt.over && h(Tag, { tone: node.attempt.check.exit === 0 ? 'success' : 'danger' }, t('task.check', { n: node.attempt.check.exit })))
        if (node.kind === 'ghost') return h('div', { key: node.key, className: 'wk-gNode wk-gGhost', style: box(node) }, h('span', null, node.waiting.task !== undefined ? t('task.waitsTask', { n: node.waiting.task }) : t('task.waitsWidth', { n: node.waiting.width })))
        if (node.kind === 'idle') return h('div', { key: node.key, className: 'wk-gNode wk-gGhost', style: box(node) }, h(StateDot, { state: 'ongoing' }), h('span', null, t('graph.leadWorking')))
        return h('div', { key: node.key, className: 'wk-gNode wk-gStand', 'data-tone': node.stand.tone, 'data-lines': node.lines, style: box(node), title: node.stand.text },
          node.stand.tone === 'ok' && h('span', { className: 'wk-dot', style: dotStyle(kit, 'done') }),
          h('span', null, node.stand.text, node.stand.mono && h('span', { className: 'wk-mono' }, ` ${node.stand.mono}`)))
      }
      const pickedTask = picked?.kind === 'task' ? page.tasks.find(task => task.id === picked.id) : null
      const pickedSaid = picked?.kind === 'said' ? page.feed.find(row => row.id === `s${picked.id}`) : null
      return h('div', { className: 'wk-pjGraph' },
        page.tasks.length === 0 && page.graph.groups.length === 0 && h('p', { className: 'wk-note' }, t('empty.tasks')),
        h('div', { ref, className: 'wk-g', role: 'group', 'aria-label': t('project.graph'), style: { height: placed?.height ?? 0 } },
          placed && h('svg', { 'aria-hidden': 'true' }, placed.edges.map(edge => h(Fragment, { key: edge.key },
            h('path', { className: 'wk-gEdge', d: edge.d, 'data-tone': edge.tone, 'data-hot': edge.tag && edge.tag === hotTag ? 'true' : undefined, style: edge.later ? { strokeOpacity: 0.15 } : undefined }),
            edge.arrow && h('path', { className: 'wk-gArrow', d: edge.arrow })))),
          placed && placed.nodes.map(draw),
          placed && placed.edges.filter(edge => edge.tag && flying.includes(edge.tag)).map(edge => h('span', { key: `${edge.key}@${step ? shownAt : fresh.stamp}`, className: 'wk-gFly', style: { offsetPath: `path('${edge.d}')` } }))),
        steps.length > 1 && h(Replay, { steps, at: shownAt, playing, caption, t, onAt: value => { setPlaying(false); setAt(value) }, onPlay: () => { if (!playing && at === null) setAt(1); setPlaying(value => !value) } }),
        pickedTask && h('ul', { className: 'wk-tasks wk-gPicked' }, h(TaskRow, { key: pickedTask.id, task: pickedTask, kit, t })),
        pickedSaid && h('div', { className: 'wk-feed wk-gPicked' }, h(FeedRow, { row: pickedSaid, page, me, kit, t })))
    }

    function ProjectPage({ id, me, kit, t, narrow, solo, mode, onMode, onBack }) {
      const version = useShared(s => s.liveVersion)
      const [page, setPage] = useState(null)
      const [error, setError] = useState(null)
      const [onBoard, setOnBoard] = useState(false)
      const graphed = mode === 'graph'
      const part = onBoard ? 'board' : graphed ? 'graph' : 'tasks'
      useEffect(() => {
        let live = true
        call(`core/project?id=${encodeURIComponent(id)}${graphed ? '&graph=1' : ''}`).then(body => { if (live) { setPage(body); setError(null) } }, reason => { if (live) setError(reason.message) })
        return () => { live = false }
      }, [id, version, graphed])
      const back = (narrow || solo) && h(Button, { variant: 'ghost', size: 'sm', 'aria-label': t('back'), onClick: onBack }, h(IconChevronLeftOutlineRegular, { size: 18 }))
      if (error) return h('section', { className: 'wk-pjPage' }, back, h('p', { className: 'wk-error', role: 'alert' }, t('error', { message: error })))
      if (!page) return h('section', { className: 'wk-pjPage' }, back, h('p', { className: 'wk-empty', role: 'status' }, t('loading')))
      const lead = page.project.lead
      const tasks = h('div', { className: 'wk-pjCol' }, h('div', { className: 'wk-h' }, t('project.tasks'), h('span', { className: 'wk-n' }, page.tasks.length)), h(TaskList, { tasks: page.tasks, kit, t }))
      const board = h('div', { className: 'wk-pjCol' }, h('div', { className: 'wk-h' }, t('project.board')), h(BoardFeed, { page, me, kit, t }))
      const graph = page.graph ? h(ProjectGraph, { page, me, kit, t, narrow }) : h('p', { className: 'wk-empty', role: 'status' }, t('loading'))
      return h('section', { className: 'wk-pjPage', 'aria-label': page.project.name },
        h('header', { className: 'wk-pjHead' },
          back,
          h('div', null, h('h2', null, page.project.name), h(PathLabel, { path: page.project.dir, className: 'wk-path' })),
          !narrow && h('div', { className: 'wk-pjMode' }, h(SegmentedControl, { id: 'wk-project-view', value: mode, label: t('project.views'), onChange: onMode, options: [{ value: 'list', label: t('project.list') }, { value: 'graph', label: t('project.graph') }] })),
          h(Button, { variant: 'outline', size: 'sm', onClick: () => openSession(lead.id), disabled: !shared.workspace, title: lead.title ?? undefined },
            h(StateDot, { state: dotOf(lead.state) }), t('project.lead'))),
        narrow && h(AskStrip, { asks: page.questions, t, cross: false }),
        narrow && h('div', { className: 'wk-switch' }, h(SegmentedControl, {
          id: 'wk-project-parts', value: part, label: page.project.name, onChange: value => { setOnBoard(value === 'board'); if (value !== 'board') onMode(value === 'graph' ? 'graph' : 'list') },
          options: [{ value: 'tasks', label: `${t('project.tasks')} ${page.tasks.length}` }, { value: 'graph', label: t('project.graph') }, { value: 'board', label: t('project.board') }],
        })),
        narrow
          ? (part === 'board' ? board : part === 'graph' ? graph : tasks)
          : graphed ? h(Fragment, null, graph, h('div', { className: 'wk-pjCols' }, board)) : h('div', { className: 'wk-pjCols' }, tasks, board))
    }

    function StartProject({ core, t, onClose, onStarted }) {
      const [dir, setDir] = useState('')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState(null)
      const start = async path => {
        setBusy(true)
        setError(null)
        try {
          const made = await call('core/start', { dir: path })
          changed()
          onStarted(made.project)
        } catch (reason) {
          setError(reason.message)
          setBusy(false)
        }
      }
      return h(Modal, { open: true, onClose, title: t('start.title'), closeLabel: t('start.close') },
        core.workspaces.length > 0 && h(Fragment, null,
          h('div', { className: 'wk-h' }, t('start.workspaces')),
          h('div', { className: 'wk-startList' }, core.workspaces.map(workspace => h('button', { key: workspace.id, type: 'button', className: 'wk-startRow', disabled: busy, onClick: () => start(workspace.dir) },
            h('span', null, workspace.name), h(PathLabel, { path: workspace.dir, className: 'wk-path' }))))),
        h('div', { className: 'wk-h' }, t('start.folder')),
        h('form', { className: 'wk-askAnswer', onSubmit: event => { event.preventDefault(); if (dir.trim() !== '') start(dir.trim()) } },
          h(Input, { value: dir, onChange: event => setDir(event.target.value), placeholder: '~/code/…', 'aria-label': t('start.folder'), disabled: busy, autoCapitalize: 'off', autoCorrect: 'off', spellCheck: false }),
          h(Button, { type: 'submit', variant: 'primary', size: 'sm', disabled: busy || dir.trim() === '' }, t('start.go'))),
        error && h('p', { className: 'wk-askError', role: 'alert' }, error))
    }

    function ProjectsView({ core, me, kit, t, open, mode, onMode, onOpen, onBack }) {
      const narrow = useNarrow()
      const [ref, width] = useWidth()
      const [starting, setStarting] = useState(false)
      const [listed, setListed] = useState(false)
      const shown = open ?? (narrow ? null : core.projects[0]?.id ?? null)
      const solo = !narrow && mode === 'graph' && !listed && shown !== null && width > 0 && width < GRAPH_ROOM
      return h('div', { className: 'wk-scroll', id: 'wk-panel' },
        h('div', { className: 'wk-projects', 'data-open': shown ? 'true' : undefined, 'data-solo': solo ? 'true' : undefined },
          h(AskStrip, { asks: core.questions, t, cross: true }),
          h('div', { ref, className: 'wk-pj' },
            h(ProjectList, { core, kit, t, open: shown, onOpen: id => { setListed(false); onOpen(id) }, onStart: () => setStarting(true) }),
            shown && h(ProjectPage, { key: shown, id: shown, me, kit, t, narrow, solo, mode, onMode: value => { setListed(false); onMode(value) }, onBack: solo ? () => setListed(true) : onBack }))),
        starting && h(StartProject, { core, t, onClose: () => setStarting(false), onStarted: id => { setStarting(false); onOpen(id) } }))
    }

    function RowMark({ sessionId }) {
      const role = useShared(s => s.roles.find(item => item.session === sessionId))
      const kit = useShared(s => s.kit)
      if (!role || kit === null) return null
      if (role.role === 'worker') return h('span', { className: 'wk-rowMark' }, `t${role.task}`)
      return h(Fragment, null,
        h('span', { className: 'wk-rowMark', 'data-lead': 'true' }, h(kit.Icon, { name: 'crown', size: 10 })),
        role.questions > 0 && h('span', { className: 'wk-badge', 'data-alert': 'warn' }, role.questions))
    }

    function RowNote({ sessionId }) {
      const t = shared.t
      const role = useShared(s => s.roles.find(item => item.session === sessionId))
      if (!role || t === null) return null
      return h('div', { className: 'wk-rowNote' }, role.role === 'lead'
        ? (role.questions > 0 ? t('row.leadAsked', { n: role.questions }) : t('row.lead'))
        : `${t('row.worker', { n: role.task })} · ${t(`task.${role.state}`)}`)
    }

    function MakeLead({ sessionId, useMenuOpenState }) {
      const t = shared.t
      const [, setMenuOpen] = useMenuOpenState()
      const on = useShared(s => s.coreOn)
      const role = useShared(s => s.roles.find(item => item.session === sessionId))
      if (!on || role || t === null) return null
      const show = link => {
        shared.linked = link
        changed()
        shared.selectPanel?.()
      }
      const adopt = () => {
        setMenuOpen(false)
        call('core/adopt', { session: sessionId }).then(made => show({ view: 'projects', project: made.project }), reason => show({ view: 'projects', error: reason.message }))
      }
      return h('button', { type: 'button', role: 'menuitem', onClick: adopt }, t('row.makeLead'))
    }

    function ChatsView({ data, kit, t, open, onOpen, onBack }) {
      const narrow = useNarrow()
      return h('div', { className: 'wk-chats', 'data-open': open ? 'true' : undefined },
        h(ChatList, { data, kit, t, open, onOpen }),
        open ? h(RoomView, { key: open, id: open, data, kit, t, onBack, showBack: narrow }) : h('div', { className: 'wk-room' }, h('div', { className: 'wk-placeholder' }, h(kit.Icon, { name: 'message-square', size: 28 }))))
    }

    function WorkPage({ translate: t }) {
      const kit = useShared(s => s.kit)
      if (kit === null || typeof kit.Composer !== 'function') return h('div', { className: 'wk-page' }, h('p', { className: 'wk-empty' }, t('kitMissing')))
      return h(Work, { t, kit })
    }

    function Work({ t, kit }) {
      const version = useShared(s => s.version)
      const linked = useShared(s => s.linked)
      const [data, setData] = useState(null)
      const [error, setError] = useState(null)
      const [view, setView] = useState('board')
      const [open, setOpen] = useState(null)
      const [from, setFrom] = useState(null)
      const [focusColumn, setFocusColumn] = useState(null)
      const liveVersion = useShared(s => s.liveVersion)
      const [core, setCore] = useState(null)
      const [project, setProject] = useState(null)
      const [coreError, setCoreError] = useState(null)
      const [projectMode, setProjectMode] = useState(readMode)
      const showProjectAs = mode => { keepMode(mode); setProjectMode(mode) }
      const stream = kit.useEventStream('api/work/events', changed)

      useEffect(() => {
        let live = true
        call('core/projects').then(body => { if (live) setCore(body) }, () => { if (live) setCore(null) })
        return () => { live = false }
      }, [liveVersion])

      useEffect(() => {
        let live = true
        call('overview').then(body => { if (live) { setData(body); setError(null) } }, reason => { if (live) setError(reason.message) })
        return () => { live = false }
      }, [version])

      useEffect(() => {
        if (!linked) return
        shared.linked = null
        if (linked.view === 'board') { setView('board'); setOpen(null); setFocusColumn(linked.column ?? null) }
        else if (linked.view === 'chats') { setView('chats'); setOpen(null) }
        else if (linked.view === 'projects') { setView('projects'); setOpen(null); setProject(linked.project ?? null); setCoreError(linked.error ?? null); if (linked.mode) showProjectAs(linked.mode) }
        else { setView('chats'); setOpen(linked.room); setFrom(null) }
      }, [linked])

      const openRoom = id => { setFrom(view); setView('chats'); setOpen(id) }
      const back = () => { setOpen(null); if (from === 'board') setView('board'); setFrom(null) }
      const tabs = [
        { value: 'board', id: 'wk-tab-board', panelId: 'wk-panel', label: h(Fragment, null, t('view.board'), data && h('span', { className: 'wk-tabCount' }, data.rooms.length)) },
        { value: 'chats', id: 'wk-tab-chats', panelId: 'wk-panel', label: h(Fragment, null, t('view.chats'), data?.mentions > 0 && h('span', { className: 'wk-tabCount', 'data-alert': 'true' }, data.mentions)) },
        ...(core?.on ? [{ value: 'projects', id: 'wk-tab-projects', panelId: 'wk-panel', label: h(Fragment, null, t('view.projects'), core.questions.length > 0 && h('span', { className: 'wk-tabCount', 'data-alert': 'warn' }, core.questions.length)) }] : []),
      ]
      const narrow = useNarrow()
      const shownView = view === 'projects' && !core?.on ? 'board' : view
      const chatOpenOnPhone = narrow && ((shownView === 'chats' && open) || (shownView === 'projects' && project))
      const me = useMemo(() => [data?.me.person, data?.me.name].filter(Boolean), [data])
      return h('div', { className: 'wk-page' },
        !chatOpenOnPhone && h('div', { className: 'wk-head' },
          h('h1', null, t('title')),
          h('span', { className: 'wk-headLive' }, h(kit.LiveStatus, { status: stream })),
          h(SegmentedTabs, { items: tabs, value: shownView, label: t('views'), size: 'sm', onChange: value => { setView(value); setCoreError(null); if (value === 'board') setOpen(null) } })),
        error && shownView !== 'projects' && h('p', { className: 'wk-error', role: 'alert' }, t('error', { message: error })),
        coreError && shownView === 'projects' && h('p', { className: 'wk-error', role: 'alert' }, coreError),
        data && shownView === 'board' && h('div', { className: 'wk-scroll', id: 'wk-panel' }, h(BoardView, { data, kit, t, onOpen: openRoom, focusColumn })),
        data && shownView === 'chats' && h(ChatsView, { data, kit, t, open, onOpen: id => { setFrom('chats'); setOpen(id) }, onBack: back }),
        shownView === 'projects' && h(ProjectsView, { core, me, kit, t, open: project, mode: projectMode, onMode: showProjectAs, onOpen: id => { setCoreError(null); setProject(id) }, onBack: () => setProject(null) }))
    }

    function KanbanGlyph({ size }) {
      const kit = useShared(s => s.kit)
      return kit === null ? null : h(kit.Icon, { name: 'square-kanban', size })
    }

    function SidebarIcon({ size }) {
      const mentions = useShared(s => s.mentions)
      const questions = useShared(s => s.questions)
      const n = mentions + questions
      return h('span', { className: 'wk-sideIcon' },
        h(KanbanGlyph, { size }),
        n > 0 && h('span', { className: 'wk-sideBadge', 'data-alert': mentions === 0 ? 'warn' : undefined }, n > 99 ? '99+' : String(n)))
    }

    function parseLink(params) {
      const value = params.get(LINK)
      if (value === null) return null
      if (value === 'board' || value === '') return { view: 'board', column: params.get('column') || null }
      if (value === 'chats') return { view: 'chats' }
      if (value === 'projects') return { view: 'projects', project: params.get('project') || null, mode: params.get('view') === 'graph' ? 'graph' : params.get('view') === 'list' ? 'list' : null }
      return { view: 'room', room: value.replace(/^#/, '') }
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => {
          let disposers = []
          let live = true
          call('strings').then(({ tables }) => {
            if (!live) return
            disposers = Object.entries(tables).map(([tag, table]) => ctx.locale.register(NS, tag, table))
          }, reason => console.warn('work: words unavailable', reason))
          return () => { live = false; for (const dispose of disposers) dispose() }
        }, 'work: dictionaries')
        const t = ctx.locale.bind(NS)
        ctx.effect(() => {
          shared.t = t
          shared.selectPanel = () => { try { ctx.get('layout')?.selectPanel(PANEL) } catch {} }
          return () => { shared.t = null; shared.selectPanel = null }
        }, 'work: words')

        ctx.effect(() => {
          if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return () => {}
          const tag = document.createElement('style')
          tag.id = STYLE_ID
          tag.textContent = CSS
          document.head.appendChild(tag)
          return () => tag.remove()
        }, 'work: styles')

        ctx.inject(['uiKit'], scope => {
          scope.effect(() => {
            shared.kit = scope.uiKit
            emit()
            return () => { shared.kit = null; emit() }
          }, 'work: kit')
        })
        ctx.inject(['uiWorkspace'], scope => {
          scope.effect(() => {
            shared.workspace = scope.uiWorkspace
            emit()
            return () => { shared.workspace = null; emit() }
          }, 'work: sessions')
        })

        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL, locale: NS, inject: () => ({ translate: t }) }, WorkPage))
        ctx.slots.inject('sidebar.session.row.trailing', () => ctx.slots.register({ name: 'sidebar.session.row.trailing', id: 'dsh-work-role', order: 50 }, RowMark))
        ctx.slots.inject('sidebar.session.row.hover', () => ctx.slots.register({ name: 'sidebar.session.row.hover', id: 'dsh-work-role', order: 50 }, RowNote))
        ctx.slots.inject('sidebar.workspaces.session.menu.item', () => ctx.slots.register({ name: 'sidebar.workspaces.session.menu.item', id: 'dsh-work-make-lead', order: 400 }, MakeLead))
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: PANEL, order: 12, locale: NS, label: () => t('panel') }, SidebarIcon))

        ctx.effect(() => {
          let timer
          const tick = () => {
            clearTimeout(timer)
            if (document.visibilityState === 'visible') refreshBadge()
            timer = setTimeout(tick, 30000)
          }
          const onVisible = () => { if (document.visibilityState === 'visible') tick() }
          document.addEventListener('visibilitychange', onVisible)
          tick()
          return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible) }
        }, 'work: badge')

        ctx.effect(() => {
          const params = new URLSearchParams(location.search)
          const link = parseLink(params)
          if (link === null) return () => {}
          params.delete(LINK)
          params.delete('column')
          params.delete('project')
          const query = params.toString()
          history.replaceState(history.state, '', `${location.pathname}${query ? `?${query}` : ''}${location.hash}`)
          shared.linked = link
          emit()
          let tries = 0
          const timer = setInterval(() => {
            const layout = ctx.get('layout')
            try {
              layout?.selectPanel(PANEL)
              if (layout) clearInterval(timer)
            } catch {
            }
            if (++tries > 50) clearInterval(timer)
          }, 100)
          return () => clearInterval(timer)
        }, 'work: links')
      },
    }
  },
})
