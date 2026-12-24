    /* ---------------- in-page confirmation dialog + shared dialog focus helpers ---------------- */
    const DIALOG_FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

    function dialogFocusables(container = /** @type {any} */ (undefined)) {
      if (!container || typeof container.querySelectorAll !== 'function') return [];
      try {
        return Array.prototype.slice.call(container.querySelectorAll(DIALOG_FOCUSABLE));
      } catch (e) {
        return [];
      }
    }

    function dialogPrevent(ev = /** @type {any} */ (undefined)) {
      if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
    }

    /** Keep Tab / Shift+Tab inside a dialog; returns true when the key was handled. */
    function trapDialogTab(container = /** @type {any} */ (undefined), ev = /** @type {any} */ (undefined)) {
      if (!ev || ev.key !== 'Tab') return false;
      const items = dialogFocusables(container);
      if (!items.length) {
        dialogPrevent(ev);
        return true;
      }
      const active = typeof document !== 'undefined' ? document.activeElement : null;
      const first = items[0];
      const last = items[items.length - 1];
      const inside = items.indexOf(active) >= 0;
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
     */
    function ConfirmDialog(props = /** @type {any} */ (undefined)) {
      const { dialog, onClose } = props;
      const boxRef = useRef(/** @type {any} */ (null));
      const cancelRef = useRef(/** @type {any} */ (null));
      const confirmRef = useRef(/** @type {any} */ (null));
      const openRef = useRef(false);
      const returnFocusRef = useRef(/** @type {any} */ (null));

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
      const close = (ok = /** @type {any} */ (undefined)) => {
        if (typeof onClose === 'function') onClose(ok);
      };
      return h(
        'div',
        {
          className: 'vg-dialog-backdrop',
          onClick: (ev = /** @type {any} */ (undefined)) => {
            if (ev.target === ev.currentTarget) close(false);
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
            onKeyDown: (ev = /** @type {any} */ (undefined)) => {
              if (ev.key === 'Escape') {
                dialogPrevent(ev);
                if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
                close(false);
                return;
              }
              trapDialogTab(ev && ev.currentTarget ? ev.currentTarget : boxRef.current, ev);
            },
          },
          h('h2', { className: 'vg-dialog-title', id: titleId }, dialog.title || t('dialog.defaultTitle')),
          dialog.description ? h('p', { className: 'vg-dialog-desc', id: descId }, dialog.description) : null,
          h(
            'div',
            { className: 'vg-dialog-actions' },
            h('button', { type: 'button', ref: cancelRef, className: 'vg-btn', onClick: () => close(false) }, dialog.cancelLabel || t('dialog.defaultCancel')),
            h('button', { type: 'button', ref: confirmRef, className: 'vg-btn ' + (danger ? 'vg-btn-danger' : 'vg-btn-primary'), onClick: () => close(true) }, dialog.confirmLabel || t('dialog.defaultConfirm'))
          )
        )
      );
    }
