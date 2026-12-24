import test from 'node:test';
import assert from 'node:assert/strict';
import { renderQr } from '../../src/host/media/qr.ts';

const URL_ = 'https://passport.bilibili.com/h5-app/passport/login/scan?navhide=1&qrcode_key=abc';

test('renderQr returns a self-contained SVG data URL (pure JS, no Python)', () => {
  const r = renderQr(URL_);
  assert.match(r.dataUrl, /^data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+$/);
  const svg = Buffer.from(r.dataUrl.split(',')[1] ?? '', 'base64').toString('utf8');
  assert.match(svg, /^<svg[\s>]/);
  assert.match(svg, /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.ok(Buffer.byteLength(svg) > 1000, 'svg is non-trivial');
  assert.ok(r.ascii.length > 100, 'unicode fallback present');
});

test('renderQr is deterministic and rejects an empty payload', () => {
  assert.deepEqual(renderQr(URL_), renderQr(URL_));
  assert.throws(() => renderQr(''));
});
