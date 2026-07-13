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
 * This mock captures schemas and handlers so unit calls apply the same input
 * defaults and structured-output validation as the MCP boundary.
 */
export function createTestServer() {
  type Schema = { parse(value: unknown): unknown };
  type Registration = {
    handler: (args: Record<string, unknown>) => Promise<TestToolResult>;
    inputSchema?: Schema;
    outputSchema?: Schema;
  };
  const registrations = new Map<string, Registration>();

  return {
    registerTool(
      name: string,
      meta: {
        title?: string;
        description?: string;
        inputSchema?: Schema;
        outputSchema?: Schema;
      },
      handler: (args: Record<string, unknown>) => Promise<TestToolResult>,
    ) {
      registrations.set(name, {
        handler,
        inputSchema: meta.inputSchema,
        outputSchema: meta.outputSchema,
      });
    },
    async callTool(name: string, args: Record<string, unknown>) {
      const registration = registrations.get(name);
      if (!registration) throw new Error(`No tool registered: ${name}`);
      const parsedArgs = registration.inputSchema
        ? (registration.inputSchema.parse(args) as Record<string, unknown>)
        : args;
      const result = await registration.handler(parsedArgs);
      if (!result.isError && result.structuredContent) {
        registration.outputSchema?.parse(result.structuredContent);
      }
      return result;
    },
    registeredTools: () => Array.from(registrations.keys()),
  };
}
