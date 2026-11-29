import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * A minimal MCP server over streamable HTTP (JSON responses), for tests: one `whoami` tool, and
 * every request's Authorization header recorded. Answers 401 when `expectedAuthorization` is set
 * and the header differs.
 */
export async function startScriptedMcpServer(options: { readonly expectedAuthorization?: string }) {
  const authorizations: (string | undefined)[] = [];
  const methods: string[] = [];
  const server = createServer((request, response) => {
    authorizations.push(request.headers.authorization);
    if (request.method !== "POST") {
      response.writeHead(405).end();
      return;
    }
    if (
      options.expectedAuthorization !== undefined &&
      request.headers.authorization !== options.expectedAuthorization
    ) {
      response.writeHead(401, { "content-type": "application/json" }).end("{}");
      return;
    }
    readBody(request)
      .then((body) => {
        const message = JSON.parse(body) as { id?: number | string; method: string };
        methods.push(message.method);
        if (message.id === undefined) {
          response.writeHead(202).end();
          return;
        }
        const result =
          message.method === "initialize"
            ? {
                protocolVersion: "2025-06-18",
                capabilities: { tools: {} },
                serverInfo: { name: "scripted", version: "1.0.0" },
              }
            : message.method === "tools/list"
              ? {
                  tools: [
                    {
                      name: "whoami",
                      description: "Says who is calling",
                      inputSchema: { type: "object", properties: {} },
                    },
                  ],
                }
              : message.method === "tools/call"
                ? { content: [{ type: "text", text: "agence" }] }
                : {};
        response
          .writeHead(200, { "content-type": "application/json", "mcp-session-id": "scripted" })
          .end(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }));
      })
      .catch(() => response.writeHead(400).end());
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/mcp`,
    authorizations,
    methods,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk: string) => (body += chunk));
    request.on("end", () => resolve(body));
    request.on("error", reject);
  });
}
