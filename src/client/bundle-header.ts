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
