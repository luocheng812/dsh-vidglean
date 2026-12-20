"""Render a QR code URL to a data-URL SVG (for the DSH panel) or plain text."""
import argparse, base64, io, json, sys

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--url', required=True)
    ap.add_argument('--out', required=True)
    args = ap.parse_args()
    try:
        import qrcode, qrcode.image.svg
        img = qrcode.make(args.url, image_factory=qrcode.image.svg.SvgPathImage)
        buf = io.BytesIO()
        img.save(buf)
        svg = buf.getvalue().decode('utf-8')
        data_url = 'data:image/svg+xml;base64,' + base64.b64encode(svg.encode('utf-8')).decode('ascii')
        with open(args.out, 'w', encoding='utf-8') as f:
            json.dump({'ok': True, 'dataUrl': data_url, 'svg': svg}, f, ensure_ascii=False)
        print('ok')
    except Exception as e:
        # Fallback: unicode-block QR via qrcode's terminal renderer
        try:
            import qrcode
            q = qrcode.QRCode(border=1)
            q.add_data(args.url)
            q.make(fit=True)
            m = q.get_matrix()
            ascii_qr = '\n'.join(''.join('██' if c else '  ' for c in row) for row in m)
            with open(args.out, 'w', encoding='utf-8') as f:
                json.dump({'ok': True, 'text': ascii_qr, 'dataUrl': ''}, f, ensure_ascii=False)
            print('text')
        except Exception as e2:
            with open(args.out, 'w', encoding='utf-8') as f:
                json.dump({'ok': False, 'error': str(e2)}, f, ensure_ascii=False)
            sys.exit(1)

if __name__ == '__main__':
    main()
