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
        kind === 'video'
          ? h('video', { ...common, 'aria-label': t('player.label') })
          : h('audio', { ...common, 'aria-label': t('player.audioLabel') }),
        h(
          'div',
          { className: 'vg-player-meta' },
          h('span', { className: 'vg-player-time' }, active !== null ? '[' + clock(active) + ']' : ''),
          h('span', { className: 'vg-hint' }, t('player.hint'))
        )
      );
    }
