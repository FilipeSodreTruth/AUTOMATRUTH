vi.mock('@/lib/assistant/bling-readonly/auth',()=>({getReadonlyBlingStatus:async()=>({configured:false,connected:false,needsReconnect:false,grantedScopes:[]})}));
vi.mock("@/lib/assistant/bling-mcp/client", () => ({createOfficialBlingMcp:vi.fn(async()=>null)}));
import { beforeEach, expect, it, vi } from "vitest";

vi.mock("@/lib/assistant/investigation/workspace", () => ({WorkspaceError: class extends Error {}, createInvestigationWorkspace: () => ({tools: [],call: vi.fn(),close: vi.fn()})}));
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

it("interrompe ciclos idênticos sem repetir a consulta", async () => {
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
  expect(execute).toHaveBeenCalledTimes(1);
  expect(result.content).toMatch(/limite|parcial/i);
});
it("executa consultas dentro do orçamento e permite síntese quando o modelo pede um lote maior", async () => {
  execute.mockResolvedValue({ name: "Projeto P", checkedAt: "2026-10-29" });
  const provider = vi.fn()
    .mockResolvedValueOnce(answer({ role: "assistant", tool_calls: Array.from({ length: 42 }, (_, i) => ({
      id: `t${i}`, type: "function", function: { name: "project_summary", arguments: JSON.stringify({ index: i }) },
    })) }))
    .mockResolvedValueOnce(answer({ role: "assistant", content: "Conferi o Projeto P. Duas consultas adicionais não foram executadas." }));
  vi.stubGlobal("fetch", provider);
  const result = await runAssistantTurn({ userId: "u", projectId: "p" }, [{ role: "user", content: "Investigue as diferenças." }]);
  expect(result.evidence).toHaveLength(40);
  expect(result.content).toContain("Conferi o Projeto P");
  const synthesisRequest = JSON.parse(provider.mock.calls[1][1].body);
  expect(synthesisRequest.tool_choice).toBe("none");
  expect(synthesisRequest.messages.filter((m: any) => m.role === "tool")).toHaveLength(42);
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

it("preserva fatos parciais verificados e distingue descoberta de evidência", async () => {
 execute.mockResolvedValue({verified:true,complete:false,rows:[{sku:"001"}]});
 vi.stubGlobal("fetch",vi.fn().mockResolvedValueOnce(answer({tool_calls:[{id:"a",function:{name:"project_summary",arguments:"{}"}}]})).mockResolvedValueOnce(answer({content:"Encontrei 001 na parcela consultada."})));
 const result=await runAssistantTurn({userId:"u",projectId:"p"},[{role:"user",content:"Investigue"}]);
 expect(result.content).toContain("parcela consultada");
});

it('reserves synthesis after investigation time is exhausted without losing verified evidence',async()=>{
 const realNow=Date.now();let elapsed=0;
 const clock=vi.spyOn(Date,'now').mockImplementation(()=>realNow+elapsed);
 execute.mockImplementation(async()=>{elapsed=136000;return {verified:true,complete:false,rows:[{sku:'kept'}]}});
 const provider=vi.fn().mockResolvedValueOnce(answer({tool_calls:[{id:'a',function:{name:'project_summary',arguments:'{}'}}]})).mockResolvedValueOnce(answer({content:'kept consta da amostra verificada.'}));
 vi.stubGlobal('fetch',provider);
 try {
 const result=await runAssistantTurn({userId:'u',projectId:'p'},[{role:'user',content:'Analise'}]);
 expect(JSON.parse(provider.mock.calls[1][1].body).tool_choice).toBe('none');
 expect(result.content).toContain('kept');expect(result.evidence).toHaveLength(1);
 } finally {clock.mockRestore()}
});

it('caps unfamiliar changing investigations at twenty total model requests including final synthesis',async()=>{
 execute.mockImplementation(async(_context,_name,args)=>({verified:true,value:args.index}));
 let round=0;
 const provider=vi.fn(async(_url:unknown,_init:any)=>{round++;return answer({tool_calls:[{id:String(round),function:{name:'project_summary',arguments:JSON.stringify({index:round})}}]})});
 vi.stubGlobal('fetch',provider);
 const result=await runAssistantTurn({userId:'u',projectId:'p'},[{role:'user',content:'Investigue métricas diferentes'}]);
 expect(execute).toHaveBeenCalledTimes(19);
 expect(provider).toHaveBeenCalledTimes(20);
 expect(JSON.parse(provider.mock.calls[19][1].body).tool_choice).toBe('none');
 expect(result.content).toMatch(/parcial/i);
});

it('keeps model context bounded across many large tool results',async()=>{
 execute.mockResolvedValue({verified:true,complete:true,source:'fixture',description:'x'.repeat(22500)});
 let count=0;const sizes:number[]=[];
 const provider=vi.fn(async(_url,init)=>{sizes.push(String(init.body).length);count++;return count<=12?answer({tool_calls:[{id:String(count),function:{name:'project_summary',arguments:JSON.stringify({index:count})}}]}):answer({content:'Resumo das fontes consultadas.'})});
 vi.stubGlobal('fetch',provider);
 await runAssistantTurn({userId:'u',projectId:'p'},[{role:'user',content:'Investigue sem despejar dados'}]);
 expect(Math.max(...sizes)).toBeLessThan(100000);
});

it('uses the final fifteen seconds for synthesis when exploration aborts while reading model output',async()=>{
 const total=new AbortController(),exploration=new AbortController();
 const original=AbortSignal.timeout.bind(AbortSignal);
 const timeout=vi.spyOn(AbortSignal,'timeout').mockImplementation(ms=>ms===150000?total.signal:ms===135000?exploration.signal:original(ms));
 execute.mockResolvedValue({verified:true,complete:false,sku:'retained'});
 const provider=vi.fn().mockResolvedValueOnce(answer({tool_calls:[{id:'1',function:{name:'project_summary',arguments:'{}'}}]})).mockResolvedValueOnce({ok:true,json:async()=>{exploration.abort();throw new Error('aborted body')}}).mockResolvedValueOnce(answer({content:'retained verificado na parcela consultada.'}));
 vi.stubGlobal('fetch',provider);
 try {
 const result=await runAssistantTurn({userId:'u',projectId:'p'},[{role:'user',content:'Investigue'}]);
 expect(result.content).toContain('retained');
 expect(provider.mock.calls[2][1].signal).toBe(total.signal);
 expect(JSON.parse(provider.mock.calls[2][1].body).tool_choice).toBe('none');
 }finally{timeout.mockRestore()}
});

it('retains completed evidence if the final provider request fails',async()=>{
 execute.mockResolvedValue({verified:true,sku:'retained'});
 vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(answer({tool_calls:[{id:'1',function:{name:'project_summary',arguments:'{}'}}]})).mockResolvedValueOnce(new Response('private',{status:503})));
 const result=await runAssistantTurn({userId:'u',projectId:'p'},[{role:'user',content:'Investigue'}]);
 expect(result.evidence).toMatchObject([{result:{sku:'retained'}}]);expect(result.content).toMatch(/parcia|evidências/i);expect(result.content).not.toContain('private');
});

it('records bounded arguments only for published read tools and redacts credentials recursively',async()=>{
 execute.mockResolvedValue({verified:true,name:'Projeto'});
 const args={filter:{sku:'001',api_key:'nested-private',clientSecret:'client-private',password:'pass-private',senha:'senha-private',access_key:'access-private',privateKey:'private-key-value',Authorization:'Bearer auth-private',note:'secret-test-provider-key Bearer note-private'},rows:Array.from({length:100},(_,i)=>({index:i,note:'x'.repeat(5000),refresh_token:'refresh-private'}))};
 const provider=vi.fn().mockResolvedValueOnce(answer({tool_calls:[{id:'1',function:{name:'project_summary',arguments:JSON.stringify(args)}},{id:'2',function:{name:'delete_product',arguments:JSON.stringify({secret:'unknown-private'})}}]})).mockResolvedValueOnce(answer({content:'Projeto verificado.'}));
 vi.stubGlobal('fetch',provider);
 const result=await runAssistantTurn({userId:'u',projectId:'p'},[{role:'user',content:'Investigue'}]);
 const trace=(result.evidence[0] as any).arguments;
 expect(trace.filter.sku).toBe('001');
 expect(JSON.stringify(trace).length).toBeLessThanOrEqual(4000);
 for(const secret of ['nested-private','client-private','pass-private','senha-private','access-private','private-key-value','auth-private','note-private','refresh-private','secret-test-provider-key'])expect(JSON.stringify(trace)).not.toContain(secret);
 expect((result.evidence[1] as any).arguments).toBeUndefined();
});
it('instructs exact filter semantics, server computation and deliberate selection scope',async()=>{
 const provider=vi.fn().mockResolvedValue(answer({content:'Consulta'}));vi.stubGlobal('fetch',provider);
 await runAssistantTurn({userId:'u',projectId:'p'},[{role:'user',content:'Compare os dados'}]);
 const system=JSON.parse(provider.mock.calls[0][1].body).messages[0].content;
 expect(system).toContain('Zero é um valor preenchido');
 expect(system).toContain('maior que zero não equivale a não nulo');
 expect(system).toContain('cruzamentos e cálculos nas operações do servidor');
 expect(system).toContain('seleção deliberada');
});
it('requires actual loaded dataset handles before enrichment and changed arguments after errors',async()=>{
 const provider=vi.fn().mockResolvedValue(answer({content:'Consulta'}));vi.stubGlobal('fetch',provider);
 await runAssistantTurn({userId:'u',projectId:'p'},[{role:'user',content:'Investigue'}]);
 const system=JSON.parse(provider.mock.calls[0][1].body).messages[0].content;
 expect(system).toContain('workspace_enrich');
 expect(system).toContain('Nunca invente datasetId');
 expect(system).toContain('workspace_load carrega primeiro uma tabela');
 expect(system).toContain('mude os argumentos inválidos');
 expect(system).not.toContain('Use idsFrom');
});
it('preserves identifier semantics and avoids redundant counts when analysis already loads the complete scope',async()=>{
 const provider=vi.fn().mockResolvedValue(answer({content:'Consulta'}));vi.stubGlobal('fetch',provider);
 await runAssistantTurn({userId:'u',projectId:'p'},[{role:'user',content:'Investigue'}]);
 const system=JSON.parse(provider.mock.calls[0][1].body).messages[0].content;
 expect(system).toContain('Preserve maiúsculas/minúsculas e zeros à esquerda');
 expect(system).toContain('lower/upper somente quando o usuário pedir explicitamente');
 expect(system).toContain('trim somente quando essa normalização estiver declarada');
 expect(system).toContain('conte a partir dos mesmos datasets completos');
 expect(system).toContain('count_products é uma otimização para contagens isoladas');
});
