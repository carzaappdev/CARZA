# Temporary: hands out the pages and prints what they say. serve.py
import http.server, json, os, sys, time, urllib.parse
PAGES = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'pages'); last = [0.0]
class H(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def log_message(self, *a): pass
    def reply(self, code, body=b'', kind='text/plain'):
        self.send_response(code); self.send_header('content-type', kind); self.send_header('content-length', str(len(body)))
        self.send_header('cache-control', 'no-store'); self.end_headers(); self.wfile.write(body)
    def do_GET(self):
        path = os.path.normpath(PAGES + urllib.parse.unquote(urllib.parse.urlparse(self.path).path))
        if os.path.isdir(path): path = os.path.join(path, 'index.html')
        if not path.startswith(PAGES) or not os.path.isfile(path): return self.reply(404)
        self.reply(200, open(path, 'rb').read(), 'text/javascript' if path.endswith('.js') else 'text/html')
    def do_POST(self):
        said = json.loads(self.rfile.read(int(self.headers['content-length']))); now = time.time()
        if now - last[0] > 1: print(flush=True)
        last[0] = now
        print(f"{now % 1000:7.2f} {said['page']:16} {said['what']}", flush=True); self.reply(200)
http.server.ThreadingHTTPServer(('127.0.0.1', 8124), H).serve_forever()
