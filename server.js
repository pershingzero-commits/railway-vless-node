'use strict';
const http = require('http');
const net = require('net');
const { WebSocketServer } = require('ws');

const PORT = 8080;
const UUID = (process.env.UUID || '').toLowerCase();
const SUB_TOKEN = process.env.SUB_TOKEN || '';
const HOSTS = [
  { host: process.env.US_HOST || '__US_HOST__', name: '美国加利福尼亚机房' },
  { host: process.env.SG_HOST || '__SG_HOST__', name: '新加坡机房' },
];

function nodeLink(host, name) {
  const q = new URLSearchParams({
    encryption: 'none',
    security: 'tls',
    sni: host,
    type: 'ws',
    host: host,
    path: '/ws',
  });
  return `vless://${UUID}@${host}:443?${q.toString()}#${encodeURIComponent(name)}`;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('ok');
    return;
  }
  if (url.pathname === '/sub') {
    if (SUB_TOKEN && url.searchParams.get('token') !== SUB_TOKEN) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('not found');
      return;
    }
    const hosts = HOSTS.filter((h) => h.host && !h.host.startsWith('__'));
    const list = hosts.length
      ? hosts
      : [{ host: req.headers.host || 'localhost', name: '节点' }];
    const body = Buffer.from(list.map((h) => nodeLink(h.host, h.name)).join('\n'), 'utf8').toString('base64');
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(body);
    return;
  }
  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('not found');
});

const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname !== '/ws') {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

function uuidBytes(uuid) {
  const hex = uuid.replace(/-/g, '');
  if (!/^[0-9a-f]{32}$/.test(hex)) return null;
  return Buffer.from(hex, 'hex');
}
const EXPECTED = uuidBytes(UUID);

wss.on('connection', (ws) => {
  let remote = null;
  let established = false;
  const queue = [];
  const cleanup = () => {
    try { if (remote) remote.destroy(); } catch (e) {}
    try { ws.close(); } catch (e) {}
  };
  ws.on('message', (data) => {
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
    if (established) {
      if (remote && !remote.destroyed) remote.write(buf);
      else queue.push(buf);
      return;
    }
    try {
      if (!EXPECTED || buf.length < 24) return cleanup();
      const version = buf[0];
      if (!buf.subarray(1, 17).equals(EXPECTED)) return cleanup();
      let idx = 17;
      const addonLen = buf[idx]; idx += 1 + addonLen;
      const cmd = buf[idx]; idx += 1;
      if (cmd !== 1) return cleanup();
      const port = buf.readUInt16BE(idx); idx += 2;
      const atyp = buf[idx]; idx += 1;
      let host = '';
      if (atyp === 1) {
        host = [...buf.subarray(idx, idx + 4)].join('.'); idx += 4;
      } else if (atyp === 2) {
        const len = buf[idx]; idx += 1;
        host = buf.subarray(idx, idx + len).toString('utf8'); idx += len;
      } else if (atyp === 3) {
        const parts = [];
        for (let i = 0; i < 16; i += 2) parts.push(buf.readUInt16BE(idx + i).toString(16));
        host = parts.join(':'); idx += 16;
      } else {
        return cleanup();
      }
      if (!host || idx > buf.length) return cleanup();
      const payload = buf.subarray(idx);
      established = true;
      remote = net.connect({ host, port }, () => {
        ws.send(Buffer.from([version, 0]));
        if (payload.length) remote.write(payload);
        for (const chunk of queue) remote.write(chunk);
        queue.length = 0;
      });
      remote.on('data', (chunk) => {
        if (ws.readyState === ws.OPEN) ws.send(chunk);
      });
      remote.on('error', cleanup);
      remote.on('close', cleanup);
    } catch (e) {
      cleanup();
    }
  });
  ws.on('close', cleanup);
  ws.on('error', cleanup);
});

server.listen(PORT, () => {
  console.log(`listening on ${PORT}`);
});
