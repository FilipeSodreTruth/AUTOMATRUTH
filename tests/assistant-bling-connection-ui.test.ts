// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { OfficialBlingConnection, type OfficialBlingStatus } from "@/components/assistant/OfficialBlingConnection";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: Root;
const empty: OfficialBlingStatus = { configured: true, grantedScopes: [], connected: false, needsReconnect: false, connectedAt: null };
afterEach(async () => { if (root) await act(async () => root.unmount()); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.history.replaceState(null, "", "/assistente"); });
async function render(status = empty) {
  const container = document.createElement("div");
  root = createRoot(container);
  await act(async () => root.render(React.createElement(OfficialBlingConnection, { projectId: "p & 1", initialStatus: status })));
  return container;
}
it("inicia autorização do projeto explícito e mantém ação pendente até redirecionar", async () => {
  let finish!: (r: Response) => void;
  const fetcher = vi.fn(() => new Promise<Response>(resolve => { finish = resolve; }));
  vi.stubGlobal("fetch", fetcher);
  const assign = vi.spyOn(window.location, "assign").mockImplementation(() => {});
  const c = await render();
  await act(async () => c.querySelector<HTMLButtonElement>("button")!.click());
  expect(fetcher).toHaveBeenCalledWith("/api/assistant/bling-readonly/start?projectId=p%20%26%201", { method: "POST" });
  expect(c.querySelector("button")!.disabled).toBe(true);
  expect(c.textContent).toContain("Abrindo Bling");
  await act(async () => finish(new Response(JSON.stringify({ authorizationUrl: "https://www.bling.com.br/Api/v3/oauth/authorize?state=safe" }))));
  expect(assign).toHaveBeenCalledWith("https://www.bling.com.br/Api/v3/oauth/authorize?state=safe");
});
it("recusa redirecionamento de outra origem e não mostra detalhes do servidor", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ authorizationUrl: "https://evil.example/?token=secret" }))));
  const assign = vi.spyOn(window.location, "assign").mockImplementation(() => {});
  const c = await render();
  await act(async () => c.querySelector<HTMLButtonElement>("button")!.click());
  expect(assign).not.toHaveBeenCalled();
  expect(c.querySelector('[role="alert"]')?.textContent).toContain("Não foi possível conectar");
  expect(c.textContent).not.toContain("secret");
  expect(c.querySelector("button")!.disabled).toBe(false);
});
it("desconecta somente o assistente e confirma a mudança", async () => {
  const fetcher = vi.fn(async () => new Response(JSON.stringify({ connected: false, needsReconnect: false, connectedAt: null })));
  vi.stubGlobal("fetch", fetcher);
  const c = await render({ ...empty, connected: true, needsReconnect: false, connectedAt: "2026-10-29" });
  expect(c.textContent).toContain("Bling conectado ao assistente");
  const disconnect=Array.from(c.querySelectorAll('button')).find(button=>button.textContent==='Desconectar Bling do assistente')!;
  expect(disconnect).toBeDefined();
  await act(async () => disconnect.click());
  expect(fetcher).toHaveBeenCalledWith("/api/assistant/bling-readonly?projectId=p%20%26%201", { method: "DELETE" });
  expect(c.textContent).toContain("Bling desconectado do assistente");
  expect(c.querySelector("button")?.textContent).toContain("Conectar Bling ao assistente");
});
it("mantém conexão quando desconectar falha sem expor erro bruto", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("secret provider error", { status: 500 })));
  const c = await render({ ...empty, connected: true });
  await act(async () => Array.from(c.querySelectorAll('button')).find(button=>button.textContent==='Desconectar Bling do assistente')!.click());
  expect(c.textContent).toContain("Bling conectado ao assistente");
  expect(c.textContent).toContain("Não foi possível desconectar");
  expect(c.textContent).not.toContain("secret");
});
it("exibe reconexão e consome aviso de retorno uma única vez sem refletir parâmetros", async () => {
  window.history.replaceState(null, "", "/assistente?blingReadonly=error&projectId=p");
  const c = await render({ ...empty, needsReconnect: true });
  expect(c.textContent).toContain("Reconectar Bling ao assistente");
  expect(c.querySelector('[role="alert"]')?.textContent).toContain("Não foi possível concluir");
  expect(window.location.search).toBe("?projectId=p");
});
it("confirma retorno autorizado sem mostrar URL ou tokens", async () => {
  window.history.replaceState(null, "", "/assistente?blingReadonly=connected");
  const c = await render({ ...empty, connected: true });
  expect(c.querySelector('[role="status"]')?.textContent).toContain("Bling conectado ao assistente");
  expect(window.location.search).toBe("");
});
it("identifica desconexão pendente mesmo quando a conexão precisa ser renovada", async () => {
  let finish!: (r: Response) => void;
  vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(resolve => { finish = resolve; })));
  const c = await render({ ...empty, needsReconnect: true });
  const disconnect = Array.from(c.querySelectorAll("button")).find(button => button.textContent?.includes("Desconectar"))!;
  await act(async () => disconnect.click());
  expect(c.textContent).toContain("Desconectando…");
  expect(c.textContent).not.toContain("Abrindo Bling");
  expect(disconnect.disabled).toBe(true);
  expect(Array.from(c.querySelectorAll("button")).find(button => button.textContent?.includes("Reconectar"))?.disabled).toBe(true);
  await act(async () => finish(new Response(null, { status: 204 })));
});
it("descreve a restrição do assistente sem prometer permissões limitadas na autorização", async () => {
  const c = await render();
  expect(c.textContent).toContain("O assistente só executa consultas");
  expect(c.textContent).toContain("Confira as permissões exibidas pelo Bling antes de autorizar");
  expect(c.textContent).not.toContain("Conexão oficial · Somente consulta");
});

it("solicita credenciais independentes sem permitir consentimento antes de configurar", async () => {
 const c = await render({ ...empty, configured: false });
 expect(c.querySelector('input[name="clientId"]')).not.toBeNull();
 expect(c.querySelector('input[name="clientSecret"]')?.getAttribute('type')).toBe('password');
 expect(Array.from(c.querySelectorAll('button')).some(button => button.textContent?.includes('Conectar Bling ao assistente'))).toBe(false);
});
it("recusa o host antigo e caminhos de autorização diferentes", async () => {
 const assign = vi.spyOn(window.location, "assign").mockImplementation(() => {});
 for (const authorizationUrl of ['https://mcp.bling.com.br/authorize','https://www.bling.com.br/evil']) {
 vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({authorizationUrl}))));
 const c = await render();
 await act(async () => c.querySelector<HTMLButtonElement>('button')!.click());
 expect(assign).not.toHaveBeenCalled();
 await act(async () => root.unmount());
 }
});
it("exibe somente os escopos concedidos verificados", async () => {
 const c = await render({ ...empty, connected: true, grantedScopes: ['98309'] });
 expect(c.querySelector('details')?.textContent).not.toContain('98309');
 expect(c.textContent).toContain('Somente consulta · 1 permissão verificada');
 expect(c.querySelector('details')?.hasAttribute('open')).toBe(false);
 expect(c.querySelector('summary')?.textContent).toBe('Ver acessos');
 expect(c.querySelector('details')?.textContent).toContain('Produtos');
 expect(c.querySelector('details')?.textContent).not.toContain('Clientes e Fornecedores');
});
it("salva credenciais no projeto independente e apaga segredo depois de falha e sucesso", async () => {
 const fetcher = vi.fn().mockResolvedValueOnce(new Response('secret error', {status: 500})).mockResolvedValueOnce(new Response('{}'));
 vi.stubGlobal('fetch', fetcher);
 const c = await render({ ...empty, configured: false });
 const form = c.querySelector('form')!;
 const clientId = c.querySelector<HTMLInputElement>('[name="clientId"]')!;
 const secret = c.querySelector<HTMLInputElement>('[name="clientSecret"]')!;
 clientId.value = 'independent-app'; secret.value = 'never-render-this';
 await act(async () => form.dispatchEvent(new Event('submit', {bubbles: true, cancelable: true})));
 expect(fetcher).toHaveBeenCalledWith('/api/assistant/bling-readonly?projectId=p%20%26%201', {method:'PUT', headers:{'content-type':'application/json'}, body:JSON.stringify({clientId:'independent-app',clientSecret:'never-render-this'})});
 expect(secret.value).toBe('');
 expect(c.textContent).not.toContain('never-render-this');
 expect(c.querySelector('[role="alert"]')).not.toBeNull();
 secret.value = 'replacement';
 await act(async () => form.dispatchEvent(new Event('submit', {bubbles: true, cancelable: true})));
 expect(c.querySelector('input[type="password"]')).toBeNull();
 expect(c.textContent).toContain('Conectar Bling ao assistente');
});

it("mantém conexão compacta recolhida e permite fechar pelo Escape sem desconectar", async () => {
  const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
  const c = document.createElement('div'); document.body.append(c); root = createRoot(c);
  await act(async () => root.render(React.createElement(OfficialBlingConnection, {
    projectId:'p', initialStatus:{...empty, connected:true, grantedScopes:['98309']}, compact:true,
  })));
  const details = c.querySelector('details')!;
  expect(details.open).toBe(false);
  expect(details.querySelector('summary')?.textContent).toContain('Bling conectado');
  details.open = true;
  await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true})));
  expect(details.open).toBe(false);
  expect(document.activeElement).toBe(details.querySelector('summary'));
  expect(fetcher).not.toHaveBeenCalled();
  c.remove();
});

it("copia o callback do domínio atual sem iniciar autorização nem enviar credenciais", async () => {
  vi.spyOn(window.location, 'origin', 'get').mockReturnValue('https://app.example');
  const writeText = vi.fn(async () => {});
  vi.spyOn(navigator.clipboard, 'writeText').mockImplementation(writeText);
  const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
  const c = await render({ ...empty, configured: false });
  const trigger = Array.from(c.querySelectorAll('button')).find(button => button.textContent?.includes('Como criar o aplicativo'))!;
  await act(async () => trigger.click());
  const dialog = document.querySelector('dialog')!;
  const callback = dialog.querySelector<HTMLInputElement>('[aria-label="URL de retorno do assistente"]');
  expect(callback?.value).toBe('https://app.example/api/assistant/bling-readonly/callback');
  const copy = dialog.querySelector<HTMLButtonElement>('[aria-label="Copiar URL de retorno"]');
  expect(copy).not.toBeNull();
  await act(async () => copy!.click());
  expect(writeText).toHaveBeenCalledWith('https://app.example/api/assistant/bling-readonly/callback');
  expect(dialog.querySelector('[role="status"]')?.textContent).toContain('copiada');
  expect(fetcher).not.toHaveBeenCalled();
  expect(c.querySelector('input[name="clientSecret"]')).not.toBeNull();
});

it("mantém callback selecionável e formulário disponível se o navegador negar a cópia", async () => {
  vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
  const c = await render({ ...empty, configured: false });
  const trigger = Array.from(c.querySelectorAll('button')).find(button => button.textContent?.includes('Como criar o aplicativo'))!;
  await act(async () => trigger.click());
  const dialog = document.querySelector('dialog')!;
  const callback = dialog.querySelector<HTMLInputElement>('[aria-label="URL de retorno do assistente"]');
  const copy = dialog.querySelector<HTMLButtonElement>('[aria-label="Copiar URL de retorno"]');
  expect(copy).not.toBeNull();
  await act(async () => copy!.click());
  expect(callback?.readOnly).toBe(true);
  expect(dialog.querySelector('[role="status"]')?.textContent).toContain('manualmente');
  expect(c.querySelector('input[name="clientId"]')).not.toBeNull();
});

it('abre o guia em modal fora do popover e fecha sem alterar a conexão', async () => {
  const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
  const c = await render();
  expect(document.querySelector('dialog')).toBeNull();
  const trigger = Array.from(c.querySelectorAll('button')).find(button => button.textContent?.includes('Como criar o aplicativo'))!;
  await act(async () => trigger.click());
  const dialog = document.querySelector('dialog')!;
  expect(dialog).not.toBeNull();
  expect(c.contains(dialog)).toBe(false);
  expect(document.body.style.overflow).toBe('hidden');
  await act(async () => dialog.querySelector<HTMLButtonElement>('[aria-label="Fechar guia"]')!.click());
  expect(document.querySelector('dialog')).toBeNull();
  expect(document.body.style.overflow).not.toBe('hidden');
  expect(fetcher).not.toHaveBeenCalled();
});

it.each([
  [401, {error:'Sessão necessária.'}, 'Sua sessão expirou'],
  [403, {error:'Origem não permitida.'}, 'endereço do site'],
  [403, {error:'Projeto ativo indisponível.'}, 'projeto ativo mudou'],
  [500, {error:'sensitive-server-detail'}, 'servidor não conseguiu salvar'],
])('explica a falha %s sem culpar credenciais nem revelar resposta bruta', async (status, body, expected) => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), {status})));
  const c = await render({...empty, configured:false});
  c.querySelector<HTMLInputElement>('[name="clientId"]')!.value = 'id';
  const secret = c.querySelector<HTMLInputElement>('[name="clientSecret"]')!;
  secret.value = 'do-not-show';
  await act(async () => c.querySelector('form')!.dispatchEvent(new Event('submit', {bubbles:true, cancelable:true})));
  expect(c.querySelector('[role="alert"]')?.textContent).toContain(expected);
  expect(c.textContent).not.toContain('sensitive-server-detail');
  expect(c.textContent).not.toContain('do-not-show');
  expect(secret.value).toBe('');
});

it('permite abrir e cancelar edição sem desconectar o app atual', async () => {
  const fetcher=vi.fn();vi.stubGlobal('fetch',fetcher);
  const c=await render({...empty,connected:true,grantedScopes:['98309']});
  const edit=Array.from(c.querySelectorAll('button')).find(b=>b.textContent?.includes('Editar aplicativo'))!;
  expect(edit).toBeDefined();
  await act(async()=>edit.click());
  expect(c.querySelector('input[name="clientSecret"]')).not.toBeNull();
  const cancel=Array.from(c.querySelectorAll('button')).find(b=>b.textContent==='Cancelar')!;
  await act(async()=>cancel.click());
  expect(c.querySelector('form')).toBeNull();
  expect(c.textContent).toContain('Bling conectado ao assistente');
  expect(fetcher).not.toHaveBeenCalled();
});
it('salva substituição explicitamente, limpa autorização e mantém callback oficial',async()=>{
  const fetcher=vi.fn(async()=>new Response('{}'));vi.stubGlobal('fetch',fetcher);
  const c=await render({...empty,connected:true,grantedScopes:['98309'],redirectUri:'http://localhost:3000/api/assistant/bling-readonly/callback'});
  const edit=Array.from(c.querySelectorAll('button')).find(b=>b.textContent?.includes('Editar aplicativo'))!;
  expect(edit).toBeDefined();await act(async()=>edit.click());
  c.querySelector<HTMLInputElement>('[name="clientId"]')!.value=' new-id ';
  c.querySelector<HTMLInputElement>('[name="clientSecret"]')!.value=' new-secret ';
  await act(async()=>c.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  expect(fetcher).toHaveBeenCalledWith('/api/assistant/bling-readonly?projectId=p%20%26%201',expect.objectContaining({method:'PUT',body:JSON.stringify({clientId:'new-id',clientSecret:'new-secret'})}));
  expect(c.querySelector('input[type="password"]')).toBeNull();
  expect(c.textContent).not.toContain('Bling conectado ao assistente');
  expect(Array.from(c.querySelectorAll('button')).some(b=>b.textContent?.includes('Conectar Bling ao assistente'))).toBe(true);
});
it('falha na edição mantém a conexão anterior e apaga só o segredo digitado',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>new Response('{}',{status:500})));
  const c=await render({...empty,connected:true,grantedScopes:['98309']});
  const edit=Array.from(c.querySelectorAll('button')).find(b=>b.textContent?.includes('Editar aplicativo'))!;
  expect(edit).toBeDefined();await act(async()=>edit.click());
  c.querySelector<HTMLInputElement>('[name="clientId"]')!.value='replacement';
  c.querySelector<HTMLInputElement>('[name="clientSecret"]')!.value='secret';
  await act(async()=>c.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  expect(c.textContent).toContain('Bling conectado ao assistente');
  expect(c.querySelector<HTMLInputElement>('[name="clientSecret"]')!.value).toBe('');
});
it('reatualiza permissões do mesmo app iniciando OAuth sem apagar a conexão',async()=>{
  const fetcher=vi.fn(async()=>Response.json({authorizationUrl:'https://www.bling.com.br/Api/v3/oauth/authorize?state=safe'}));vi.stubGlobal('fetch',fetcher);
  vi.spyOn(window.location,'assign').mockImplementation(()=>{});
  const c=await render({...empty,connected:true,grantedScopes:['98309']});
  const reconnect=Array.from(c.querySelectorAll('button')).find(b=>b.textContent?.includes('Atualizar permissões'))!;
  expect(reconnect).toBeDefined();await act(async()=>reconnect.click());
  expect(fetcher).toHaveBeenCalledWith('/api/assistant/bling-readonly/start?projectId=p%20%26%201',{method:'POST'});
});
it('guia usa callback do servidor e oferece domínio oficial ao abrir pelo alias',async()=>{
  const c=await render({...empty,configured:false,redirectUri:'https://automatruth.truthcommerce.com.br/api/assistant/bling-readonly/callback'});
  const canonical=c.querySelector<HTMLAnchorElement>('a[href="https://automatruth.truthcommerce.com.br/assistente"]');
  expect(canonical).not.toBeNull();
  expect(c.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(true);
  const trigger=Array.from(c.querySelectorAll('button')).find(b=>b.textContent?.includes('Como criar o aplicativo'))!;
  await act(async()=>trigger.click());
  expect(document.querySelector<HTMLInputElement>('dialog [aria-label="URL de retorno do assistente"]')!.value).toBe('https://automatruth.truthcommerce.com.br/api/assistant/bling-readonly/callback');
});
