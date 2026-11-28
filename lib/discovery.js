// Lets FieldPlan workstations find the main computer on the office network automatically (UDP broadcast).
const dgram = require('dgram');
const os = require('os');
const DISCOVERY_PORT = 41234;
const MAGIC = 'FIELDPLAN_DISCOVER_V1';

function startResponder(port, name) {
  const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  sock.on('message', (msg, rinfo) => {
    if (msg.toString() !== MAGIC) return;
    const reply = Buffer.from(JSON.stringify({ app: 'FieldPlan', name: name || os.hostname(), port, version: process.env.FIELDPLAN_VERSION || require('../package.json').version }));
    sock.send(reply, rinfo.port, rinfo.address);
  });
  sock.on('error', () => { try { sock.close(); } catch {} });
  sock.bind(DISCOVERY_PORT, () => { try { sock.setBroadcast(true); } catch {} });
  sock.unref();
  return sock;
}

// Used by workstations: broadcast and collect answers for `ms` milliseconds
function discover(ms = 1500) {
  return new Promise((resolve) => {
    const found = new Map();
    const sock = dgram.createSocket('udp4');
    sock.on('message', (msg, rinfo) => {
      try { const j = JSON.parse(msg.toString()); if (j.app === 'FieldPlan') found.set(rinfo.address + ':' + j.port, { ...j, address: rinfo.address, url: `http://${rinfo.address}:${j.port}` }); } catch {}
    });
    sock.on('error', () => {});
    sock.bind(() => {
      sock.setBroadcast(true);
      const targets = new Set(['255.255.255.255']);
      for (const i of Object.values(os.networkInterfaces()).flat()) {
        if (!i || i.family !== 'IPv4' || i.internal) continue;
        const ip = i.address.split('.').map(Number), mask = i.netmask.split('.').map(Number);
        targets.add(ip.map((b, k) => (b & mask[k]) | (~mask[k] & 255)).join('.'));
      }
      for (const t of targets) sock.send(MAGIC, DISCOVERY_PORT, t, () => {});
      sock.send(MAGIC, DISCOVERY_PORT, '127.0.0.1', () => {});
    });
    setTimeout(() => { try { sock.close(); } catch {} resolve([...found.values()]); }, ms);
  });
}

module.exports = { startResponder, discover, DISCOVERY_PORT };
