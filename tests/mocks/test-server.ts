import type { AppContext } from "../../src/context.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { PicnicClientInstance } from "../../src/tools/client.js";
import { ConfirmationStore } from "../../src/tools/confirmations.js";
import { MutationCoordinator } from "../../src/tools/mutation-coordinator.js";

export function createTestContext(client: unknown): AppContext {
  return {
    picnic: {
      validateAuth: async () => {},
      getClient: () => client as PicnicClientInstance,
    },
    confirmations: new ConfirmationStore(),
    mutations: new MutationCoordinator(),
  };
}

export function asMcpServer(server: ReturnType<typeof createTestServer>): McpServer {
  return server as unknown as McpServer;
}

type TestToolResult = {
  content: Array<{ type: string; text: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
};

export function structuredContent(result: TestToolResult): Record<string, unknown> {
  if (!result.structuredContent) {
    throw new Error("Structured content missing from response");
  }
  return result.structuredContent;
}

/**
 * Helper for unit-testing MCP tool handlers.
 *
 * The real McpServer.registerTool signature is:
 *   registerTool(name, metadata, handler) => void
 *
 * This mock captures the handler so tests can invoke it directly with args,
 * bypassing the MCP transport layer entirely.
 */
export function createTestServer() {
  const handlers = new Map<
    string,
    (args: Record<string, unknown>) => Promise<TestToolResult>
  >();

  return {
    registerTool(
      name: string,
      _meta: { title?: string; description?: string },
      handler: (args: Record<string, unknown>) => Promise<TestToolResult>,
    ) {
      handlers.set(name, handler);
    },
    async callTool(name: string, args: Record<string, unknown>) {
      const h = handlers.get(name);
      if (!h) throw new Error(`No tool registered: ${name}`);
      return await h(args);
    },
    registeredTools: () => Array.from(handlers.keys()),
  };
}
