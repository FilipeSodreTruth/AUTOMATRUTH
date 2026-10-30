import {getReadonlyBlingStatus} from "./bling-readonly/auth";
import {createReadonlyBlingTools} from "./bling-readonly/tools";
import { createOfficialBlingMcp } from "./bling-mcp/client";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { requireAssistantAccess, type AssistantContext } from "./access";
import { executeReadTool, READ_TOOL_DEFINITIONS } from "./read-tools";

export type ComparisonReader = (runId: string) => Promise<unknown>;

// No HTTP endpoint or credentials exposed: one authenticated context per MCP session.
export async function createAssistantMcp(
  context: AssistantContext,
  comparisonResult?: ComparisonReader,
) {
  // Discovery errors must not prevent local catalog and comparison evidence.
  const ownStatus=await getReadonlyBlingStatus(context);
  const official = ownStatus.configured ? await createReadonlyBlingTools(context).catch(()=>null) : await createOfficialBlingMcp(context).catch(() => null);
  const server = new Server(
    { name: "automatruth-project-reader", version: "1.0.0" },
    { capabilities: { tools: {} } },
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [...READ_TOOL_DEFINITIONS.map((tool) => ({
      ...tool,
      inputSchema: tool.inputSchema as { type: "object" },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
      },
    })), ...(official?.tools ?? [])],
  }));
  server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
    try {
      const current = await requireAssistantAccess(context.projectId);
      if (current.context.userId !== context.userId)
        throw new Error("Sessão alterada.");
      const name = request.params.name;
      if (!READ_TOOL_DEFINITIONS.some((tool) => tool.name === name) && !official?.tools.some(tool=>tool.name===name))
        throw new Error("Ferramenta não permitida.");
      let result: unknown;
      if (name.startsWith("bling_") && official) {
        const currentConnection=await getReadonlyBlingStatus(context);
        if(currentConnection.configured!==ownStatus.configured)throw new Error("A conexão mudou; inicie uma nova sessão de consulta.");
        result = await official.call(name, request.params.arguments ?? {}, {signal: extra.signal});
      } else if (name === "get_comparison_result" && comparisonResult) {
        const args = request.params.arguments;
        if (
          !args ||
          Object.keys(args).length !== 1 ||
          typeof args.runId !== "string" ||
          !args.runId ||
          args.runId.length > 200
        )
          throw new Error("Identificador inválido.");
        result = await comparisonResult(args.runId);
      } else {
        result = await executeReadTool(
          context,
          name,
          request.params.arguments ?? {},
          { signal: extra.signal },
        );
      }
      const serialized = JSON.stringify(result);
      const safe =
        serialized.length > 24000
          ? JSON.stringify({
              incomplete: true,
              message:
                "Resultado grande; refine a consulta ou abra o relatório.",
              preview: serialized.slice(0, 12000),
            })
          : serialized;
      return { content: [{ type: "text" as const, text: safe }] };
    } catch {
      return {
        isError: true,
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({
              error:
                "Consulta indisponível ou ferramenta/argumentos não permitidos. Nenhum produto foi alterado.",
            }),
          },
        ],
      };
    }
  });
  const client = new Client({
    name: "automatruth-assistant",
    version: "1.0.0",
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  try {
    await client.connect(clientTransport);
  } catch (error) {
    await server.close();
    throw error;
  }
  return {
    client,
    close: async () => {
      await Promise.allSettled([client.close(), server.close(), official?.close()]);
    },
  };
}
