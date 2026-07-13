import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

/**
 * Build a fake MCP server that records tool registrations and invocations.
 * Used by unit tests to call tool handlers in isolation without spinning up
 * the real stdio transport.
 */
export function createMockMcpServer(): MockMcpServer {
  const registeredTools = new Map<string, { name: string; description: string }>();
  const invocations: Array<{ name: string; args: any }> = [];

  const server = {
    registerTool(
      name: string,
      _meta: { title?: string; description?: string },
      handler: (args: any) => Promise<any>,
    ) {
      registeredTools.set(name, {
        name,
        description: _meta.description ?? "",
      });
      return server as any;
    },

    async invokeTool(name: string, args: any) {
      const handler = (server as any).__handlers?.get(name);
      if (!handler) throw new Error(`No handler registered for tool: ${name}`);
      invocations.push({ name, args });
      return await handler(args);
    },

    __registeredTools: registeredTools,
    __invocations: invocations,
  } as unknown as MockMcpServer;

  server.__handlers = new Map<string, (args: any) => Promise<any>>();

  // Monkey-patch registerTool to also store the handler for later invocation
  const origRegister = server.registerTool.bind(server);
  (server as any).registerTool = function (
    name: string,
    meta: { title?: string; description?: string },
    handler: (args: any) => Promise<any>,
  ) {
    (server as any).__handlers.set(name, handler);
    return origRegister(name, meta, handler);
  };

  return server as MockMcpServer;
}

export interface MockMcpServer extends McpServer {
  __registeredTools: Map<string, { name: string; description: string }>;
  __invocations: Array<{ name: string; args: any }>;
}
