"""Run: python launch/tests/test_api.py (needs fastapi + httpx). Exercises Launch's account/key/API endpoints with a stand-in model manager (no engine needed)."""
import os, sys, tempfile, types, uuid, json
from pathlib import Path

home = tempfile.mkdtemp()
os.environ['HOME'] = home
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

# Stand-ins for the engine modules server.py imports (they need torch).
for name, attrs in {'launch.chat': ['ChatFormat', 'ToolStream'], 'launch.engine': ['SampleParams'], 'launch.manager': ['COLOSSUS', 'Manager', 'read_map']}.items():
    m = types.ModuleType(name)
    for a in attrs:
        setattr(m, a, {} if a == 'COLOSSUS' else (lambda *x, **k: {}) if a == 'read_map' else type(a, (), {}))
    sys.modules[name] = m

import launch.store as st
st.HOME = Path(home) / '.launch'
from launch.store import Store
import launch.server as srv
srv.BILLING = Path(home) / '.launch' / 'billing.json'
from fastapi.testclient import TestClient

class Mgr:
    model_id = None; ctx = 8192
    def installed(self): return ['qwen']
store = Store(Path(home) / '.launch' / 'launch.db')
c = TestClient(srv.create_app(Mgr(), store))
ok = []
def check(name, cond, info=''):
    ok.append(cond); print(('PASS ' if cond else 'FAIL ') + name + ('' if cond else f'  → {info}'))

inst = str(uuid.uuid4())
r = c.get('/v1/models', headers={'X-Kestrel-Install': inst})
check('keyless install can use the server', r.status_code == 200, r.text)
r = c.get('/v1/kstrl/account', headers={'X-Kestrel-Install': inst})
check('keyless install has the Free daily plan', r.status_code == 200 and r.json()['plan'] == 'free' and r.json()['usage']['limit'] == 2500, r.text)
r = c.get('/v1/models')
check('no key and no install id is refused', r.status_code == 401, r.text)
srv.BILLING.parent.mkdir(parents=True, exist_ok=True); srv.BILLING.write_text(json.dumps({'open_access': False}))
r = c.get('/v1/models', headers={'X-Kestrel-Install': inst})
check('keyless access can be turned off', r.status_code == 401, r.text)
srv.BILLING.write_text('{}')

# accounts and API keys
r = c.post('/v1/kstrl/auth/signup', json={'email': 'dev@example.com', 'password': 'password123', 'name': 'Dev'})
akey = r.json()['key']; H = {'Authorization': f'Bearer {akey}'}
r = c.get('/v1/kstrl/api', headers=H)
check('API tab: balance starts at 0', r.status_code == 200 and r.json()['credits'] == 0 and r.json()['keys'] == [] and r.json()['canBuy'] is False, r.text)
r = c.post('/v1/kstrl/api/keys', headers=H, json={'name': 'my app'})
check('API key needs a paid balance first', r.status_code == 402, r.text)
r = c.post('/v1/kstrl/api/checkout', headers=H, json={'packs': 1})
check('buying needs Stripe set up on the server', r.status_code == 503, r.text)
r = c.get('/v1/kstrl/api', headers={'X-Kestrel-Install': inst})
check('installs without an account can\'t use the API tab', r.status_code in (401, 403), r.text)
uid = store.user('dev@example.com')['id']
store.add_purchase('cs_test_1', uid, 100000, 500)
check('a paid purchase is credited exactly once', store.mark_paid('cs_test_1') and not store.mark_paid('cs_test_1') and store.api_credits(uid) == 100000)
r = c.post('/v1/kstrl/api/keys', headers=H, json={'name': 'my app'})
apikey = r.json().get('key', '')
check('API key created after paying', r.status_code == 200 and apikey.startswith('sk-kestrel-') and len(r.json()['keys']) == 1, r.text)
r = c.get('/v1/models', headers={'Authorization': f'Bearer {apikey}'})
check('API key works', r.status_code == 200, r.text)
r = c.get('/v1/kstrl/api', headers=H)
check('the API tab lists every Colossus model, Colossus 4 included', r.status_code == 200 and 'colossus-4' in r.json().get('models', []), r.text)
rt = srv.request_route(True, {'x-kstrl-model': 'colossus-2.1', 'x-kstrl-mode': 'complete'}, {'model': 'colossus-3'})
check('API keys are billed for the model they ask for, not a cheaper one in a header', rt['colossus'] == 'colossus-3' and rt['hdr_model'] is None and rt['mode'] is None, rt)
rt = srv.request_route(False, {'x-kstrl-model': 'colossus-4', 'x-kstrl-mode': 'plan'}, {'model': ''})
check('Kestrel Code still picks model and mode with its headers', rt['colossus'] == 'colossus-4' and rt['mode'] == 'plan', rt)
check('Colossus 4 costs 6x', st.credits(1000, 0, 'colossus-4', None) == 6, st.credits(1000, 0, 'colossus-4', None))
r = c.get('/v1/kstrl/api', headers={'Authorization': f'Bearer {apikey}'})
check('an API key can\'t manage the account', r.status_code == 403, r.text)
store.add_api_credits(uid, -1e9)
r = c.post('/v1/chat/completions', headers={'Authorization': f'Bearer {apikey}'}, json={'messages': [{'role': 'user', 'content': 'hi'}]})
check('API key stops when the balance is used up (402)', r.status_code == 402, r.text)
prefix = c.get('/v1/kstrl/api', headers=H).json()['keys'][0]['prefix']
r = c.delete(f'/v1/kstrl/api/keys/{prefix}', headers=H)
check('deleting an API key', r.status_code == 200 and r.json()['keys'] == [], r.text)
r = c.get('/v1/models', headers={'Authorization': f'Bearer {apikey}'})
check('a deleted key is refused', r.status_code == 401, r.text)

# usernames
r = c.post('/v1/kstrl/account', headers=H, json={'name': 'dev_kd'})
check('setting a username', r.status_code == 200 and c.get('/v1/kstrl/account', headers=H).json()['name'] == 'dev_kd', r.text)
r = c.post('/v1/kstrl/account', headers=H, json={'name': 'no spaces please'})
check('a bad username is refused', r.status_code == 400, r.text)
r = c.post('/v1/kstrl/account', headers={'X-Kestrel-Install': inst}, json={'name': 'someone'})
check('a username needs an account', r.status_code in (401, 403), r.text)
r = c.get('/v1/models', headers={'Authorization': 'Bearer sk-nope'})
check('an unknown key says invalid_key (Kestrel Code only signs out on that)', r.status_code == 401 and r.json()['error']['code'] == 'invalid_key', r.text)

# revoking deletes
k = store.create(plan='free', name='temp')
row = store.find(k)
store.delete(row['hash'])
check('revoking deletes the key row', store.find(k) is None)
print(f'\n{sum(ok)}/{len(ok)} passed')
sys.exit(0 if all(ok) else 1)
