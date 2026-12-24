/** Bilibili login QR rendering in pure JS (uqr, MIT, zero dependencies). Replaces python/qr_svg.py. */
import { renderSVG, renderUnicode } from 'uqr';

export interface QrRender {
  dataUrl: string;
  svg: string;
  ascii: string;
}

/**
 * Render a QR payload to a data-URL SVG (and a Unicode fallback), matching the
 * contract the panel already consumes: { dataUrl, svg, ascii }.
 */
export function renderQr(url: unknown): QrRender {
  const payload = String(url ?? '');
  if (!payload) throw new Error('empty QR payload');
  const svg = renderSVG(payload, { border: 2 });
  const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
  return { dataUrl, svg, ascii: renderUnicode(payload) };
}
