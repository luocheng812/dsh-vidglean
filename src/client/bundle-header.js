/** dsh-vidglean (观笺) client: sidebar panel for multi-platform video learning & knowledge base. */
window.__ModuleLoader__.load({
  id: 'dsh-vidglean',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useRef, useCallback } = React;

    const PANEL_ID = 'dsh-vidglean';
    const API = 'api/vidglean';
    // Cross-panel hand-off: a KB search hit stores { id, sec, tab } here, then switches the
    // main panel to the study app, which consumes it on mount (state.js). Reset on consume.
    let kbHandoff = null;
    // Cross-panel navigation callbacks, filled in by panel-apply.js from ctx.layout.selectPanel.
    let openKbPanel = null;
    let openStudyPanel = null;