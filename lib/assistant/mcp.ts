import {CollectionError} from "./investigation/sources";
import {createInvestigationWorkspace, WorkspaceError} from "./investigation/workspace";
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
  options: {signal?: AbortSignal} = {},
) {
  // Discovery errors must not prevent local catalog and comparison evidence.
  const ownStatus=await duringInitialization(getReadonlyBlingStatus(context), options.signal);
  const official = await duringInitialization<Awaited<ReturnType<typeof createReadonlyBlingTools>> | Awaited<ReturnType<typeof createOfficialBlingMcp>>>(
    (ownStatus.configured ? createReadonlyBlingTools(context, options) : createOfficialBlingMcp(context, options)).catch(()=>null),
    options.signal, async session=>{await session?.close();},
  );
  const workspace = createInvestigationWorkspace(context, options);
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
    })), ...(official?.tools ?? []), ...workspace.tools],
  }));
  server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
    try {
      options.signal?.throwIfAborted();
      extra.signal.throwIfAborted();
      const current = await requireAssistantAccess(context.projectId);
      if (current.context.userId !== context.userId || current.context.projectId !== context.projectId)
        throw new Error("Sessão alterada.");
      options.signal?.throwIfAborted();
      extra.signal.throwIfAborted();
      const name = request.params.name;
      if (!READ_TOOL_DEFINITIONS.some((tool) => tool.name === name) && !official?.tools.some(tool=>tool.name===name) && !workspace.tools.some(tool=>tool.name===name))
        throw new Error("Ferramenta não permitida.");
      let result: unknown;
      if (workspace.tools.some(tool=>tool.name===name)) {
        result = await workspace.call(name, request.params.arguments ?? {}, {signal: extra.signal});
      } else if (name.startsWith("bling_") && official) {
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
    } catch (error) {
      const correction = error instanceof WorkspaceError || error instanceof CollectionError ? {
        code: /^[A-Z_]{1,60}$/.test(error.code) ? error.code : "READ_TOOL_FAILED",
        hint: error.hint.replace(/(?:Bearer|Basic)\s+\S+/gi,"[autorização omitida]").slice(0,800),
      } : {};
      return {
        isError: true,
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({
              error: "Consulta indisponível ou ferramenta/argumentos não permitidos. Nenhum produto foi alterado.",
              code: "READ_TOOL_FAILED",
              hint: "Confira o contrato e os campos em workspace_describe; corrija os argumentos. Se a sessão ou conexão mudou, inicie outra consulta. Falhas não comprovam ausência.",
              ...correction,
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
  try {
    await duringInitialization(server.connect(serverTransport), options.signal, ()=>server.close());
    await duringInitialization(client.connect(clientTransport, {signal:options.signal}), options.signal, ()=>client.close());
  } catch (error) {
    await Promise.allSettled([server.close(), official?.close(), Promise.resolve(workspace.close())]);
    throw error;
  }
  return {
    client,
    close: async () => {
      await Promise.allSettled([client.close(), server.close(), official?.close(), Promise.resolve(workspace.close())]);
    },
  };
}

// Database reads cannot always be interrupted. Stop awaiting at the deadline and close
// any authenticated resource that finishes creating after its caller has left.
function duringInitialization<T>(pending: Promise<T>, signal?: AbortSignal, closeLate?: (value:T)=>Promise<unknown>|unknown): Promise<T> {
  if (!signal) return pending;
  return new Promise<T>((resolve,reject)=>{
    let settled=false;
    const aborted=()=>{if(settled)return;settled=true;reject(new Error("Tempo limite ao iniciar a consulta; sessão encerrada."));};
    if(signal.aborted)aborted();else signal.addEventListener("abort",aborted,{once:true});
    pending.then(value=>{
      if(settled){Promise.resolve().then(()=>closeLate?.(value)).catch(()=>{});return;}
      settled=true;signal.removeEventListener("abort",aborted);resolve(value);
    },()=>{
      if(settled)return;
      settled=true;signal.removeEventListener("abort",aborted);reject(new Error("Não foi possível iniciar a sessão de consulta."));
    });
  });
}
