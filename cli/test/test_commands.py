import pty, os, time, select, re, json, sys, tempfile, subprocess

# Every kestrel command in a real pseudo-terminal, against a fake server. Run: python3 cli/test/test_commands.py
HERE = os.path.dirname(os.path.abspath(__file__))
CLI = os.path.join(HERE, '..', 'kestrel.cjs')
PROJ = tempfile.mkdtemp(prefix='kestrel-proj-')
server = subprocess.Popen(['node', os.path.join(HERE, 'mock-server.cjs')], stdout=subprocess.PIPE)
server.stdout.readline()  # 'mock up'
import atexit; atexit.register(server.kill)
results = []

def session(home, args=()):
    pid, fd = pty.fork()
    if pid == 0:
        os.chdir(PROJ)
        os.environ['HOME'] = home
        os.environ['COLUMNS'] = '100'
        os.environ['KESTREL_URL'] = 'http://127.0.0.1:18765'
        os.execvp('node', ['node', CLI, *args])
    buf = [b'']
    def read(t=1.0):
        end = time.time() + t
        while time.time() < end:
            r, _, _ = select.select([fd], [], [], 0.05)
            if r:
                try: buf[0] += os.read(fd, 65536)
                except OSError: return
    def send(b, t=1.0):
        mark = len(buf[0]); os.write(fd, b); read(t)
        return re.sub(r'\x1b\[[0-9;?]*[A-Za-z]', '', buf[0][mark:].decode('utf8', 'replace'))
    def alive():
        try: return os.waitpid(pid, os.WNOHANG) == (0, 0)
        except ChildProcessError: return False
    read(2.5)
    return send, alive, pid

def check(name, ok, detail=''):
    results.append((name, ok))
    print(('PASS ' if ok else 'FAIL ') + name + ('' if ok else '  →  ' + detail.strip()[-300:].replace('\n', ' | ')))

def home_with(cfg):
    h = tempfile.mkdtemp(); os.makedirs(h + '/.kestrel')
    json.dump(cfg, open(h + '/.kestrel/config.json', 'w')); return h

open(PROJ + '/math.js', 'w').write('export const add = (a, b) => a - b;\n')
h = home_with({'key': 'sk-test', 'url': 'http://127.0.0.1:18765'})
send, alive, pid = session(h)
o = send(b'/help\r'); check('/help lists commands', '/model' in o and '/exit' in o, o)
o = send(b'/model\r', 1); o += send(b'\x1b[B', 0.4); o += send(b'\r', 1); check('/model with arrow keys + Enter', 'Using Colossus 4' in o and 'Using Colossus 4.1' not in o, o)
o = send(b'/model\r', 1); o += send(b'3', 1); check('/model with a number key', 'Using Colossus 3' in o, o)
o = send(b'/model\r', 1); o += send(b'\x1b', 1); o += send(b'/help\r', 1); check('/model Esc cancels and the prompt still works', '/model' in o.split('Esc to cancel')[-1], o)
check('model saved to config', json.load(open(h + '/.kestrel/config.json')).get('model') == 'colossus-3')
o = send(b'fix the add function\r', 4); check('a request asks before editing', 'Edit' in o and '[y]es' in o, o)
o = send(b'n\r', 4); check('declining keeps the file unchanged', 'a - b' in open(PROJ + '/math.js').read(), o)
o = send(b'/yes\r'); check('/yes', 'won’t ask' in o, o)
o = send(b'fix the add function\r', 5); check('with /yes the edit happens without asking', 'a + b' in open(PROJ + '/math.js').read() and '[y]es' not in o, o)
o = send(b'/clear\r', 1.5); check('/clear redraws the welcome', 'Welcome to' in o, o)
o = send(b'/login\r', 1.5); o += send(b'4', 1); o += send(b'sk-new-key\r', 1); o += send(b'\r', 1.5)
cfg = json.load(open(h + '/.kestrel/config.json'))
check('/login with an API key (hidden typing)', cfg.get('key') == 'sk-new-key' and 'sk-new-key' not in o, o)
o = send(b'/login\r', 1.5); o += send(b'\x1b', 1); check('/login Esc cancels', 'Cancelled' in o, o)
o = send(b'/help\r'); check('prompt works after /login', '/model' in o, o)
o = send(b'\x03', 1); check('Ctrl+C once warns', 'again to exit' in o, o)
o = send(b'\x03', 1); time.sleep(0.5); check('Ctrl+C twice exits', not alive(), o)

send, alive, pid = session(h)
o = send(b'/exit\r', 1); time.sleep(0.4); check('/exit', not alive(), o)
send, alive, pid = session(h)
o = send(b'/logout\r', 1); time.sleep(0.4); check('/logout', 'Logged out' in o and 'key' not in json.load(open(h + '/.kestrel/config.json')), o)

h2 = tempfile.mkdtemp()
send, alive, pid = session(h2, ['login'])
o = send(b'3', 3); check('kestrel login → no account (no key needed)', 'without an account' in o and not json.load(open(h2 + '/.kestrel/config.json')).get('key'), o)
def run(args, home):
    return subprocess.run(['node', CLI, *args], cwd=PROJ, env={**os.environ, 'HOME': home, 'KESTREL_URL': 'http://127.0.0.1:18765'}, capture_output=True, text=True, timeout=30, stdin=subprocess.DEVNULL)
r = run(['logout'], h2); check('kestrel logout', 'Logged out' in r.stdout and 'key' not in json.load(open(h2 + '/.kestrel/config.json')), r.stdout + r.stderr)
r = run(['--version'], h2); check('kestrel --version', 'Kestrel' in r.stdout, r.stdout)
r = run(['--help'], h2); check('kestrel --help', 'kestrel -p' in r.stdout, r.stdout)
open(PROJ + '/math.js', 'w').write('export const add = (a, b) => a - b;\n')
r = run(['-p', 'fix', 'the', 'add', 'function'], home_with({'key': 'sk-test', 'url': 'http://127.0.0.1:18765'}))
check('kestrel -p is read-only', 'a - b' in open(PROJ + '/math.js').read() and 'Read' in r.stdout, r.stdout + r.stderr)
r = run(['-p', '--yes', 'fix', 'it'], home_with({'key': 'sk-test', 'url': 'http://127.0.0.1:18765'}))
check('kestrel -p --yes edits', 'a + b' in open(PROJ + '/math.js').read(), r.stdout + r.stderr)
print(f"\n{sum(ok for _, ok in results)}/{len(results)} passed")
sys.exit(0 if all(ok for _, ok in results) else 1)
