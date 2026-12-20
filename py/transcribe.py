"""Transcribe audio with faster-whisper; emits JSON segments on stdout."""
import json, sys, argparse

def fetch_model(model_name, dest):
    """Download a CTranslate2 Whisper model from the HF mirror into dest."""
    import os, urllib.request
    base = os.environ.get('HF_ENDPOINT', 'https://hf-mirror.com').rstrip('/')
    files = ['config.json', 'preprocessor_config.json', 'tokenizer.json', 'vocabulary.txt', 'model.bin']
    os.makedirs(dest, exist_ok=True)
    for name in files:
        out = os.path.join(dest, name)
        if os.path.isfile(out) and os.path.getsize(out) > 1000:
            continue
        url = base + '/Systran/faster-whisper-' + model_name + '/resolve/main/' + name
        tmp = out + '.part'
        print('downloading model file ' + name, file=sys.stderr, flush=True)
        req = urllib.request.Request(url, headers={'User-Agent': 'dsh-vidglean'})
        with urllib.request.urlopen(req, timeout=120) as r, open(tmp, 'wb') as f:
            while True:
                chunk = r.read(1024 * 1024)
                if not chunk: break
                f.write(chunk)
        os.replace(tmp, out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('audio')
    ap.add_argument('--model', default='small')
    ap.add_argument('--language', default='zh')
    ap.add_argument('--output', required=True)
    args = ap.parse_args()
    # Hugging Face direct can be unreachable on some networks; allow a mirror via env.
    # Users can override with HF_ENDPOINT (e.g. a local mirror). Default stays official.
    import os
    if not os.environ.get('HF_ENDPOINT'):
        os.environ['HF_ENDPOINT'] = 'https://hf-mirror.com'
    os.environ.setdefault('HF_HUB_DISABLE_XET', '1')
    # Prefer a model downloaded into the plugin data dir. If missing, fetch it
    # from the mirror with a streaming HTTP GET (huggingface_hub may hang on
    # large Xet downloads on slow/unstable networks).
    # Model directory follows the plugin data root (new name first; legacy ~/.dsh/bili-study fallback).
    env_home = os.environ.get('VIDGLEAN_HOME') or os.environ.get('BILI_STUDY_HOME')
    if env_home:
        data_root = env_home
    else:
        dsh_home = os.environ.get('DSH_HOME') or os.path.join(os.path.expanduser('~'), '.dsh')
        data_root = os.path.join(dsh_home, 'vidglean')
        legacy_root = os.path.join(dsh_home, 'bili-study')
        if not os.path.isdir(data_root) and os.path.isdir(legacy_root):
            data_root = legacy_root
    local_dir = os.path.join(data_root, 'models', 'faster-whisper-' + args.model)
    model_bin = os.path.join(local_dir, 'model.bin')
    if not (os.path.isfile(model_bin) and os.path.getsize(model_bin) > 1000000):
        fetch_model(args.model, local_dir)
    model_source = local_dir if os.path.isfile(model_bin) else args.model
    from faster_whisper import WhisperModel
    model = WhisperModel(model_source, device='cpu', compute_type='int8')
    # PyAV 19 is incompatible with faster-whisper 1.2's decode_audio; decode our
    # 16 kHz mono WAV with the standard library instead and pass a float32 array.
    audio_input = args.audio
    try:
        if args.audio.lower().endswith('.wav'):
            import wave
            import numpy as np
            with wave.open(args.audio, 'rb') as w:
                assert w.getnchannels() == 1 and w.getframerate() == 16000 and w.getsampwidth() == 2
                raw = w.readframes(w.getnframes())
            audio_input = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    except Exception:
        audio_input = args.audio
    lang = None if args.language in ('', 'auto', 'None', None) else args.language
    segments, info = model.transcribe(audio_input, language=lang, vad_filter=True, beam_size=5)
    out = []
    for s in segments:
        out.append({'start': round(float(s.start), 2), 'end': round(float(s.end), 2), 'text': (s.text or '').strip()})
    payload = {'language': getattr(info, 'language', args.language), 'duration': getattr(info, 'duration', None), 'segments': [x for x in out if x['text']]}
    with open(args.output, 'w', encoding='utf-8') as f:
        json.dump(payload, f, ensure_ascii=False)
    print(json.dumps({'ok': True, 'count': len(payload['segments'])}))

if __name__ == '__main__':
    main()
