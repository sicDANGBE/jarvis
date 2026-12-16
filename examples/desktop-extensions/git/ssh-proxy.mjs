// ProxyCommand for ssh: goes through Jarvis's network gateway, which decides and tells the user.
// Usage: ssh-proxy.mjs <host> <port>, with JARVIS_NETWORK_PROXY=http://127.0.0.1:<port>.
import { request } from "node:http";

const [host, port] = process.argv.slice(2);
const proxy = new URL(process.env.JARVIS_NETWORK_PROXY ?? "");
const fail = (message) => {
  process.stderr.write(`${message}\n`);
  process.exit(1);
};
const tunnel = request({
  host: proxy.hostname,
  port: proxy.port,
  method: "CONNECT",
  path: `${host.includes(":") ? `[${host}]` : host}:${port}`,
});
tunnel.on("connect", (response, socket, head) => {
  if (response.statusCode !== 200) fail(`Blocked by Jarvis (${response.statusCode})`);
  if (head.length > 0) process.stdout.write(head);
  socket.pipe(process.stdout);
  process.stdin.pipe(socket);
  socket.on("error", () => process.exit(1));
  socket.on("close", () => process.exit(0));
});
tunnel.on("error", () => fail("Jarvis's network gateway is unreachable"));
tunnel.end();
