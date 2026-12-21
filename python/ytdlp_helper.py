"""yt-dlp helper for the dsh-vidglean plugin (YouTube + generic yt-dlp sources).

Writes UTF-8 JSON files instead of printing metadata to stdout so Windows console
code pages cannot garble titles or captions.
"""
import argparse, glob, json, os, sys

def _opts(proxy, cookies, extra=None):
    o = {'quiet': True, 'no_warnings': True, 'noplaylist': True, 'cachedir': False}
    # Some local proxies (corporate MITM / Clash) break TLS verification for
    # non-YouTube sites. Opt in via env when the user's proxy needs it.
    if os.environ.get('VIDGLEAN_YTDLP_NO_CHECK_CERTIFICATES') == '1':
        o['nocheckcertificate'] = True
    if proxy:
        o['proxy'] = proxy
    if cookies and os.path.isfile(cookies):
        o['cookiefile'] = cookies
    if extra:
        o.update(extra)
    return o

def _write(path, data):
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False)

def _langs(d):
    return sorted((d or {}).keys())

def cmd_meta(args):
    from yt_dlp import YoutubeDL
    with YoutubeDL(_opts(args.proxy, args.cookies)) as ydl:
        info = ydl.extract_info(args.url, download=False)
    if info.get('entries'):
        info = info['entries'][0]
    out = {
        'id': info.get('id'), 'extractor': info.get('extractor') or info.get('extractor_key') or '', 'extractor_key': info.get('extractor_key') or '', 'title': info.get('title') or info.get('fulltitle') or '',
        'channel': info.get('channel') or info.get('uploader') or '',
        'uploader': info.get('uploader') or '', 'uploader_id': info.get('uploader_id') or '',
        'duration': info.get('duration') or 0, 'thumbnail': info.get('thumbnail') or '',
        'description': (info.get('description') or '')[:4000],
        'upload_date': info.get('upload_date') or '', 'view_count': info.get('view_count'),
        'like_count': info.get('like_count'), 'webpage_url': info.get('webpage_url') or args.url,
        'is_live': bool(info.get('is_live')), 'availability': info.get('availability'),
        'subtitles': _langs(info.get('subtitles')), 'automatic_captions': _langs(info.get('automatic_captions')),
        'chapters': [{'title': c.get('title'), 'start': c.get('start_time'), 'end': c.get('end_time')} for c in (info.get('chapters') or [])],
        'has_manual_en': 'en' in (info.get('subtitles') or {}),
    }
    out['ok'] = True
    _write(args.out, out)
    print(json.dumps({'ok': True, 'wrote': args.out}))

def cmd_thumb(args):
    """Download the video thumbnail to a local file via yt-dlp's HTTP stack (honours proxy)."""
    from yt_dlp import YoutubeDL
    with YoutubeDL(_opts(args.proxy, args.cookies)) as ydl:
        info = ydl.extract_info(args.url, download=False)
        if info.get('entries'): info = info['entries'][0]
        url = info.get('thumbnail') or ''
        if not url:
            raise ValueError('no thumbnail url')
        r = ydl.urlopen(url)
        data = r.read()
    with open(args.out, 'wb') as f: f.write(data)
    _write(args.out + '.json', {'ok': True, 'bytes': len(data)})
    print(json.dumps({'ok': True, 'bytes': len(data)}))

def cmd_captions(args):
    from yt_dlp import YoutubeDL
    os.makedirs(args.outdir, exist_ok=True)
    langs = [x.strip() for x in args.langs.split(',') if x.strip()]
    for lang in langs:
        for f in glob.glob(os.path.join(args.outdir, 'cap.*.json3')):
            try: os.remove(f)
            except OSError: pass
        o = _opts(args.proxy, args.cookies, {
            'skip_download': True, 'writesubtitles': True, 'writeautomaticsub': True,
            'subtitleslangs': [lang], 'subtitlesformat': 'json3',
            'outtmpl': {'default': os.path.join(args.outdir, 'cap.%(ext)s')},
        })
        try:
            with YoutubeDL(o) as ydl:
                ydl.download([args.url])
        except Exception as e:
            sys.stderr.write('caption attempt ' + lang + ' failed: ' + str(e)[:240] + '\n')
        files = glob.glob(os.path.join(args.outdir, 'cap.*.json3'))
        if files:
            exact = os.path.join(args.outdir, 'cap.' + lang + '.json3')
            chosen = exact if os.path.isfile(exact) else sorted(files)[0]
            _write(args.out, {'ok': True, 'lang': lang, 'file': chosen})
            print(json.dumps({'ok': True, 'lang': lang, 'file': chosen}))
            return
    _write(args.out, {'ok': False, 'error': 'no subtitle file downloaded for ' + ','.join(langs)})
    sys.exit(2)

def cmd_download(args):
    from yt_dlp import YoutubeDL
    os.makedirs(args.outdir, exist_ok=True)
    if args.mode == 'audio':
        fmt = 'bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio/best'
        tmpl = os.path.join(args.outdir, 'audio.%(ext)s')
    else:
        h = int(args.max_height or 720)
        fmt = ('bestvideo[height<=%d][ext=mp4][vcodec^=avc1]+bestaudio[ext=m4a]/' % h +
               'bestvideo[height<=%d][ext=mp4]+bestaudio[ext=m4a]/' % h +
               'best[height<=%d][ext=mp4]/best' % h)
        tmpl = os.path.join(args.outdir, 'video.%(ext)s')
    o = _opts(args.proxy, args.cookies, {'format': fmt, 'outtmpl': {'default': tmpl}, 'merge_output_format': 'mp4'})
    if args.ffmpeg:
        o['ffmpeg_location'] = args.ffmpeg
    with YoutubeDL(o) as ydl:
        info = ydl.extract_info(args.url, download=True)
        if info.get('entries'): info = info['entries'][0]
        rd = (info.get('requested_downloads') or [{}])[0]
        path = rd.get('filepath') or ydl.prepare_filename(info)
    _write(args.out, {'ok': True, 'path': path, 'mode': args.mode, 'title': info.get('title')})
    print(json.dumps({'ok': True, 'path': path}))

def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest='cmd', required=True)
    for name in ('meta', 'captions', 'download', 'thumb'):
        s = sub.add_parser(name)
        s.add_argument('url')
        s.add_argument('--proxy', default='')
        s.add_argument('--cookies', default='')
        s.add_argument('--out', default='')
    m = sub.choices['meta']; m.set_defaults(func=cmd_meta)
    c = sub.choices['captions']; c.add_argument('--outdir', required=True); c.add_argument('--langs', required=True); c.set_defaults(func=cmd_captions); c.set_defaults(out='')
    d = sub.choices['download']; d.add_argument('--outdir', required=True); d.add_argument('--mode', choices=['audio', 'video'], default='audio'); d.add_argument('--max-height', default='720'); d.add_argument('--ffmpeg', default=''); d.set_defaults(func=cmd_download); d.set_defaults(out='')
    t = sub.choices['thumb']; t.set_defaults(func=cmd_thumb)
    args = ap.parse_args()
    if not args.out:
        args.out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'ytdlp-result.json')
    try:
        args.func(args)
    except Exception as e:
        try:
            err_path = args.out + '.json' if args.cmd == 'thumb' else args.out
            _write(err_path, {'ok': False, 'error': str(e)[:1000]})
        except Exception: pass
        sys.stderr.write(str(e)[:800] + '\n')
        sys.exit(1)

if __name__ == '__main__':
    main()
