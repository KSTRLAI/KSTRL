// Fake Kestrel server for cli/test/test_commands.py: register, then read → edit → answer.
const http = require('http');
let n = 0;
http.createServer((req, res) => { let b = ''; req.on('data', (d) => b += d); req.on('end', () => {
  if (req.url === '/v1/kstrl/register') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ key: 'sk-launch-cli', plan: 'free' })); }
  const body = JSON.parse(b || '{}'); const lastUser = body.messages.map((m) => m.role).lastIndexOf('user'); const tools = body.messages.slice(lastUser).filter((m) => m.role === 'tool').length;
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const send = (o) => res.write('data: ' + JSON.stringify(o) + '\n\n');
  if (tools === 0) send({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'read_file', arguments: '{"path":"math.js"}' } }] } }] });
  else if (tools === 1) send({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'c2', type: 'function', function: { name: 'edit_file', arguments: JSON.stringify({ path: 'math.js', old_text: 'a - b', new_text: 'a + b' }) } }] } }] });
  else for (const w of ['Fixed ', '`add` — it was ', 'subtracting.']) send({ choices: [{ index: 0, delta: { content: w } }] });
  res.end('data: [DONE]\n\n');
}); }).listen(18765, () => console.log('mock up'));
