vi.mock('@/lib/assistant/bling-readonly/auth',()=>({getReadonlyBlingStatus:async()=>({configured:false,connected:false,needsReconnect:false,grantedScopes:[]})}));
vi.mock("@/lib/assistant/bling-mcp/client", () => ({createOfficialBlingMcp:vi.fn(async()=>null)}));
import { beforeEach, expect, it, vi } from "vitest";

const execute = vi.hoisted(() => vi.fn());
vi.mock("@/lib/assistant/read-tools", () => ({
  READ_TOOL_DEFINITIONS: [
    {
      name: "project_summary",
      description: "Resumo",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
    },
  ],
  executeReadTool: execute,
}));
vi.mock("@/lib/assistant/access", () => ({
  requireAssistantAccess: vi.fn(async () => ({
    context: { userId: "u", projectId: "p" },
  })),
}));
import { runAssistantTurn } from "@/lib/assistant/agent";

beforeEach(() => {
  vi.unstubAllGlobals();
  execute.mockReset();
  process.env.AI_API_KEY = "secret-test-provider-key";
});
const answer = (message: unknown) =>
  new Response(
    JSON.stringify({
      choices: [{ message }],
      usage: { prompt_tokens: 10, completion_tokens: 3 },
    }),
    { status: 200 },
  );

it("consulta ferramentas pelo MCP e mantém evidências fora do texto inventado", async () => {
  execute.mockResolvedValue({ name: "Projeto P", checkedAt: "2026-10-29" });
  const provider = vi
    .fn()
    .mockResolvedValueOnce(
      answer({
        role: "assistant",
        tool_calls: [
          {
            id: "t1",
            type: "function",
            function: { name: "project_summary", arguments: "{}" },
          },
        ],
      }),
    )
    .mockResolvedValueOnce(
      answer({ role: "assistant", content: "Projeto P, consultado agora." }),
    );
  vi.stubGlobal("fetch", provider);
  const result = await runAssistantTurn({ userId: "u", projectId: "p" }, [
    { role: "user", content: "Qual é o projeto?" },
  ]);
  expect(result.content).toContain("Projeto P");
  expect(result.evidence).toMatchObject([
    { tool: "project_summary", result: { name: "Projeto P" } },
  ]);
  expect(result.usage.prompt_tokens).toBe(20);
});

it("limita solicitações repetidas do modelo a oito ferramentas", async () => {
  execute.mockResolvedValue({ ok: true });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      answer({
        role: "assistant",
        tool_calls: [
          {
            id: Math.random().toString(),
            type: "function",
            function: { name: "project_summary", arguments: "{}" },
          },
        ],
      }),
    ),
  );
  const result = await runAssistantTurn({ userId: "u", projectId: "p" }, [
    { role: "user", content: "consulte" },
  ]);
  expect(result.evidence).toHaveLength(8);
  expect(result.content).toMatch(/limite|parcial/i);
});
it("executa consultas dentro do orçamento e permite síntese quando o modelo pede um lote maior", async () => {
  execute.mockResolvedValue({ name: "Projeto P", checkedAt: "2026-10-29" });
  const provider = vi.fn()
    .mockResolvedValueOnce(answer({ role: "assistant", tool_calls: Array.from({ length: 10 }, (_, i) => ({
      id: `t${i}`, type: "function", function: { name: "project_summary", arguments: "{}" },
    })) }))
    .mockResolvedValueOnce(answer({ role: "assistant", content: "Conferi o Projeto P. Duas consultas adicionais não foram executadas." }));
  vi.stubGlobal("fetch", provider);
  const result = await runAssistantTurn({ userId: "u", projectId: "p" }, [{ role: "user", content: "Investigue as diferenças." }]);
  expect(result.evidence).toHaveLength(8);
  expect(result.content).toContain("Conferi o Projeto P");
  const synthesisRequest = JSON.parse(provider.mock.calls[1][1].body);
  expect(synthesisRequest.tool_choice).toBe("none");
  expect(synthesisRequest.messages.filter((m: any) => m.role === "tool")).toHaveLength(10);
});

it("não disponibiliza ferramentas de escrita sugeridas pelo modelo", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(
        answer({
          role: "assistant",
          tool_calls: [
            {
              id: "t",
              type: "function",
              function: { name: "delete_product", arguments: '{"id":"1"}' },
            },
          ],
        }),
      )
      .mockResolvedValueOnce(answer({ content: "Não posso excluir." })),
  );
  const result = await runAssistantTurn({ userId: "u", projectId: "p" }, [
    { role: "user", content: "exclua" },
  ]);
  expect(execute).not.toHaveBeenCalled();
  expect(JSON.stringify(result.evidence)).toMatch(/permitida|disponível/i);
});

it("falha de provedor não vaza resposta bruta ou chave", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response("secret-test-provider-key internal secret", {
          status: 401,
        }),
    ),
  );
  await expect(
    runAssistantTurn({ userId: "u", projectId: "p" }, [
      { role: "user", content: "oi" },
    ]),
  ).rejects.toThrow("Provedor de IA indisponível (HTTP 401)");
});

it("não confunde falta de configuração com resposta factual", async () => {
  delete process.env.AI_API_KEY;
  await expect(
    runAssistantTurn({ userId: "u", projectId: "p" }, [
      { role: "user", content: "oi" },
    ]),
  ).rejects.toThrow(/AI_API_KEY/);
});

it("não publica alegações factuais se o modelo ignora todas as ferramentas", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      answer({ content: "O SKU 001 existe no Bling e não tem erros." }),
    ),
  );
  const result = await runAssistantTurn({ userId: "u", projectId: "p" }, [
    { role: "user", content: "SKU 001 existe?" },
  ]);
  expect(result.content).not.toContain("existe no Bling");
  expect(result.content).toMatch(/sem consultar|não foi possível verificar/i);
});

it("não publica certeza inventada depois de todas as consultas falharem", async () => {
  execute.mockResolvedValue({ complete: false, error: "Bling indisponível" });
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(
        answer({
          tool_calls: [
            {
              id: "t",
              type: "function",
              function: { name: "project_summary", arguments: "{}" },
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        answer({ content: "O SKU existe no Bling sem erros." }),
      ),
  );
  const result = await runAssistantTurn({ userId: "u", projectId: "p" }, [
    { role: "user", content: "Verifique o produto" },
  ]);
  expect(result.content).not.toContain("existe no Bling");
  expect(result.content).toMatch(/não foi possível verificar/i);
});
it('descreve a conta própria e impede fallback silencioso no prompt enviado',async()=>{const fetcher=vi.fn().mockResolvedValue(new Response(JSON.stringify({choices:[{message:{content:'Consulta.'}}]})));vi.stubGlobal('fetch',fetcher);await runAssistantTurn({projectId:'p',userId:'u'},[{role:'user',content:'Consultar Bling'}]);const body=JSON.parse(String(fetcher.mock.calls[0][1].body));const system=body.messages.find((message:any)=>message.role==='system').content;expect(system).toContain('bling_read_*');expect(system).toContain('aplicativo próprio');expect(system).toContain('escopos');expect(system).toContain('sem fallback');expect(system).not.toContain('As ferramentas bling_* consultam a conta MCP oficial conectada');});

it('sends domain guidance separating remote excluded history from local counts and manual review',async()=>{
  const provider=vi.fn().mockResolvedValue(answer({role:'assistant',content:'Resposta'}));
  vi.stubGlobal('fetch',provider);
  await runAssistantTurn({userId:'u',projectId:'p'},[{role:'user',content:'Quais produtos locais faltam no Bling?'}]);
  const request=JSON.parse(provider.mock.calls[0][1].body);
  const system=request.messages.find((message:any)=>message.role==='system').content;
  expect(system).toContain('historicalExcludedRemoteRecords conta registros remotos excluídos');
  expect(system).toContain('não conta registros locais nem SKUs distintos');
  expect(system).toContain('Não recomende conferência manual nem decidir se devem continuar ativos por esse histórico');
  expect(system).toContain('se todos estão presentes, responda diretamente que nenhum falta');
});
