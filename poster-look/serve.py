# Temporary: hands the page and the test videos to the simulated iPhone and writes down what it says.
import http.server, json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
CLIPS = sys.argv[1]
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def reply(self, body, kind):
        self.send_response(200); self.send_header('content-type', kind)
        self.send_header('content-length', str(len(body))); self.end_headers(); self.wfile.write(body)
    def do_GET(self):
        p = self.path.split('?')[0]
        if p == '/clips.json':
            names = sorted(os.listdir(CLIPS))
            return self.reply(json.dumps([{'name': n, 'type': 'video/quicktime' if n.endswith('.mov') else 'video/mp4'} for n in names]).encode(), 'application/json')
        if p.startswith('/clips/'):
            return self.reply(open(os.path.join(CLIPS, os.path.basename(p)), 'rb').read(), 'application/octet-stream')
        name = {'/': 'index.html', '/look.js': 'look.js'}.get(p)
        if not name: self.send_response(404); self.send_header('content-length', '0'); return self.end_headers()
        self.reply(open(os.path.join(HERE, name), 'rb').read(), 'text/html' if name.endswith('html') else 'text/javascript')
    def do_POST(self):
        said = self.rfile.read(int(self.headers['content-length'])).decode()
        print(said, flush=True)
        self.reply(b'ok', 'text/plain')
        if '"done"' in said: open(os.path.join(CLIPS, '..', 'done'), 'w').close()
http.server.ThreadingHTTPServer(('127.0.0.1', 8123), H).serve_forever()
