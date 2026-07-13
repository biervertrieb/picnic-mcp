import type { AppContext } from "../../src/context.js";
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
    (args: Record<string, unknown>) => Promise<{ content: Array<{ type: string; text: string }>; isError?: boolean }>
  >();

  return {
    registerTool(
      name: string,
      _meta: { title?: string; description?: string },
      handler: (args: Record<string, unknown>) => Promise<{ content: Array<{ type: string; text: string }>; isError?: boolean }>,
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
