/**
 * Le seul chemin réseau des commandes du bac à sable (issue #55) : un proxy HTTP sur
 * `127.0.0.1:<port tiré au hasard>`, dans le process main. Chaque tentative (CONNECT pour HTTPS,
 * requête HTTP simple) passe par la passerelle réseau : décision selon la politique, trace,
 * avertissement de l'utilisateur. Le bac à sable n'autorise que ce port en TCP et aucun UDP :
 * pas de DNS direct, pas d'autre sortie.
 */
import { createServer, request as httpRequest, type IncomingMessage, type Server } from "node:http";
import { connect, isIP, type Socket } from "node:net";
import { lookup } from "node:dns/promises";

import {
  PRE_CHECKED,
  type NetworkDecision,
  type NetworkLimit,
  type NetworkTarget,
} from "./network-gateway";

export interface SandboxProxyGateway {
  check(source: "sandbox", target: NetworkTarget, limit?: NetworkLimit): NetworkDecision;
}

async function resolve(host: string): Promise<string[]> {
  if (isIP(host)) return [host];
  try {
    return (await lookup(host, { all: true })).map((entry) => entry.address);
  } catch {
    return [];
  }
}

function deny(socket: Socket, status: number, reason: string): void {
  socket.end(
    `HTTP/1.1 ${status} Blocked by Jarvis\r\ncontent-type: text/plain; charset=utf-8\r\nconnection: close\r\n\r\n${reason}\n`,
  );
}

export class SandboxProxy {
  private server: Server | undefined;
  private listeningPort = 0;

  /** `limit` : hôtes restreints par un assistant (issue #99), en plus de la politique. */
  constructor(
    private readonly gateway: SandboxProxyGateway,
    private readonly limit?: NetworkLimit,
  ) {}

  get port(): number {
    return this.listeningPort;
  }

  async start(): Promise<number> {
    if (this.server) return this.listeningPort;
    const server = createServer((request, response) => {
      this.forward(request).then(
        (upstream) => {
          if (!upstream) {
            response.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
            response.end("Blocked by Jarvis\n");
            return;
          }
          upstream.on("response", (answer) => {
            response.writeHead(answer.statusCode ?? 502, answer.headers);
            answer.pipe(response);
          });
          request.on("error", () => upstream.destroy());
          response.on("error", () => upstream.destroy());
          upstream.on("error", () => {
            if (!response.headersSent) response.writeHead(502);
            response.end();
          });
          request.pipe(upstream);
        },
        () => {
          response.writeHead(502);
          response.end();
        },
      );
    });
    server.on("clientError", (_error, socket) => socket.destroy());
    server.on("connect", (request: IncomingMessage, client: Socket, head: Buffer) => {
      this.tunnel(request, client, head).catch(() => client.destroy());
    });
    await new Promise<void>((resolvePromise) => server.listen(0, "127.0.0.1", resolvePromise));
    const address = server.address();
    this.listeningPort = typeof address === "object" && address ? address.port : 0;
    this.server = server;
    return this.listeningPort;
  }

  stop(): void {
    this.server?.close();
    this.server = undefined;
  }

  /** CONNECT host:port — HTTPS and any other TCP protocol. */
  private async tunnel(request: IncomingMessage, client: Socket, head: Buffer): Promise<void> {
    // The command may hang up at any time: an unhandled socket error would crash the main process.
    client.on("error", () => client.destroy());
    const match = /^\[?([^\]]+?)\]?:(\d{1,5})$/.exec(request.url ?? "");
    if (!match) return deny(client, 400, "Bad CONNECT target");
    const host = match[1]!;
    const port = Number(match[2]);
    const addresses = await resolve(host);
    const decision = this.gateway.check("sandbox", { host, port, addresses }, this.limit);
    if (!decision.allowed || addresses.length === 0) {
      return deny(client, 403, decision.allowed ? "Host not found" : decision.reason);
    }
    const upstream = connect({ host: addresses[0], port, [PRE_CHECKED]: true } as never);
    upstream.on("connect", () => {
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head.length > 0) upstream.write(head);
      upstream.pipe(client);
      client.pipe(upstream);
    });
    upstream.on("error", () => deny(client, 502, "Connection failed"));
    client.on("close", () => upstream.destroy());
  }

  /** A plain HTTP request with an absolute URL. */
  private async forward(request: IncomingMessage) {
    let url: URL;
    try {
      url = new URL(request.url ?? "");
    } catch {
      return undefined;
    }
    if (url.protocol !== "http:") return undefined;
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const port = url.port ? Number(url.port) : 80;
    const addresses = await resolve(host);
    const decision = this.gateway.check("sandbox", { host, port, addresses }, this.limit);
    if (!decision.allowed || addresses.length === 0) return undefined;
    const headers = { ...request.headers };
    delete headers["proxy-connection"];
    delete headers["proxy-authorization"];
    return httpRequest({
      host: addresses[0],
      port,
      method: request.method,
      path: `${url.pathname}${url.search}`,
      headers: { ...headers, host: url.host },
      [PRE_CHECKED]: true,
    } as never);
  }
}
