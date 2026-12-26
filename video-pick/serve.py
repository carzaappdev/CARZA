# Temporary: hands the page and the clips to the browser, keeps what it uploads piece by piece, plays it back in ranges. serve.py <clips> <stored> [served only]
import http.server, json, os, sys, urllib.parse
HERE = os.path.dirname(os.path.abspath(__file__)); CLIPS, STORED = sys.argv[1:3]
class H(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def log_message(self, *a): pass
    def reply(self, code, body=b'', kind='text/plain', extra={}):
        self.send_response(code); self.send_header('content-type', kind); self.send_header('content-length', str(len(body)))
        for k, v in extra.items(): self.send_header(k, v)
        self.end_headers(); self.wfile.write(body)
    def do_GET(self):
        path = urllib.parse.unquote(urllib.parse.urlparse(self.path).path)
        if path in ('/', '/pick.js'):
            name = 'index.html' if path == '/' else 'pick.js'
            return self.reply(200, open(os.path.join(HERE, name), 'rb').read(), 'text/html' if path == '/' else 'text/javascript')
        if path == '/list': return self.reply(200, json.dumps(sorted(f for f in os.listdir(CLIPS) if f.startswith('s-'))).encode(), 'application/json')
        base = {'/clips/': CLIPS, '/stored/': STORED}.get(path[:path.find('/', 1) + 1])
        file = os.path.join(base, os.path.basename(path)) if base else ''
        if not os.path.isfile(file): return self.reply(404)
        size = os.path.getsize(file); a, b, code = 0, size - 1, 200
        wanted = self.headers.get('range')
        if wanted:
            a, _, b = wanted.split('=')[1].partition('-'); a = int(a); b = min(int(b) if b else size - 1, size - 1); code = 206
        self.send_response(code); self.send_header('content-type', 'video/quicktime' if file.endswith('mov') else 'video/mp4')
        self.send_header('content-length', str(b - a + 1)); self.send_header('accept-ranges', 'bytes')
        if code == 206: self.send_header('content-range', f'bytes {a}-{b}/{size}')
        self.end_headers()
        with open(file, 'rb') as f:
            f.seek(a); left = b - a + 1
            try:
                while left > 0:
                    got = f.read(min(left, 1 << 20)); self.wfile.write(got); left -= len(got)
            except (BrokenPipeError, ConnectionResetError): self.close_connection = True
    def body(self):
        left = int(self.headers['content-length']); out = []
        while left > 0:
            got = self.rfile.read(min(left, 1 << 20))
            if not got: break
            out.append(got); left -= len(got)
        return b''.join(out)
    def do_PATCH(self):
        q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query); data = self.body()
        file = os.path.join(STORED, os.path.basename(q['name'][0])); at = int(q['from'][0])
        if at == 0: open(file, 'wb').close()
        if os.path.getsize(file) != at or len(data) != int(self.headers['content-length']): return self.reply(409)
        with open(file, 'ab') as f: f.write(data)
        self.reply(204)
    def do_POST(self):
        print(self.body().decode(), flush=True); self.reply(200, b'ok')
http.server.ThreadingHTTPServer(('127.0.0.1', 8124), H).serve_forever()
