// CONNECT proxy with a host allowlist: the only way out of a run container.
// ALLOW is a comma-separated list of host names; ".example.com" matches subdomains.
import http from 'node:http';
import net from 'node:net';

const allow = process.env.ALLOW.split(',');
const allowed = (host) => allow.some((rule) => (rule.startsWith('.') ? host.endsWith(rule) : host === rule));

const server = http.createServer((req, res) => {
  console.log(`DENY plain ${req.url}`);
  res.writeHead(403).end();
});
server.on('connect', (req, client, head) => {
  const [host, port] = req.url.toLowerCase().split(':');
  client.on('error', () => {});
  if (port !== '443' || !allowed(host)) {
    console.log(`DENY ${req.url}`);
    client.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    return;
  }
  console.log(`ALLOW ${host}`);
  const upstream = net.connect(443, host, () => {
    client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    upstream.write(head);
    upstream.pipe(client).pipe(upstream);
  });
  upstream.on('error', () => client.destroy());
  client.on('close', () => upstream.destroy());
});
server.listen(3128, '0.0.0.0');
