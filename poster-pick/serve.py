# Temporary: hands the page to the simulated iPhone and writes down what it says.
import http.server, os
HERE = os.path.dirname(os.path.abspath(__file__))
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def reply(self, code, body, kind):
        self.send_response(code); self.send_header('content-type', kind)
        self.send_header('content-length', str(len(body))); self.end_headers(); self.wfile.write(body)
    def do_GET(self):
        name = {'/': 'index.html', '/pick.js': 'pick.js'}.get(self.path.split('?')[0])
        if not name: return self.reply(404, b'', 'text/plain')
        self.reply(200, open(os.path.join(HERE, name), 'rb').read(), 'text/html' if name.endswith('html') else 'text/javascript')
    def do_POST(self):
        print(self.rfile.read(int(self.headers['content-length'])).decode(), flush=True)
        self.reply(200, b'ok', 'text/plain')
http.server.ThreadingHTTPServer(('127.0.0.1', 8124), H).serve_forever()
