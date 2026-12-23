/** dsh-vidglean (观笺) client: sidebar panel for multi-platform video learning & knowledge base. */
window.__ModuleLoader__.load({
  id: 'dsh-vidglean',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useRef, useCallback } = React;

    const PANEL_ID = 'dsh-vidglean';
    const API = 'api/vidglean';
