import { afterEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ access: vi.fn(), configure: vi.fn(), start: vi.fn(), finish: vi.fn() }));
vi.mock('@/lib/assistant/access', () => ({ requireAssistantAccess: mocks.access }));
vi.mock('@/lib/assistant/bling-readonly/auth', () => ({ configureReadonlyBling: mocks.configure, startReadonlyBlingConnection: mocks.start, finishReadonlyBlingConnection: mocks.finish }));
import { PUT, POST } from '@/app/api/assistant/bling-readonly/route';
import { GET as callback } from '@/app/api/assistant/bling-readonly/callback/route';
afterEach(() => { vi.resetAllMocks(); vi.unstubAllEnvs(); });
function setup() {
  vi.stubEnv('APP_BASE_URL', 'https://app.example');
  mocks.access.mockResolvedValue({ context: { projectId: 'p', userId: 'u' } });
  mocks.start.mockResolvedValue({ authorizationUrl: 'https://www.bling.com.br/Api/v3/oauth/authorize' });
}
function put(origin: string, extra: Record<string, string> = {}) {
  return PUT(new Request('http://0.0.0.0:3000/api/assistant/bling-readonly?projectId=p', {
    method: 'PUT', headers: { origin, 'content-type': 'application/json', ...extra }, body: JSON.stringify({ clientId: 'id', clientSecret: 'secret' }),
  }));
}
it('aceita a origem pública configurada atrás do proxy sem comparar com o endereço interno', async () => {
  setup();
  const response = await put('https://app.example');
  expect(response.status).toBe(200);
  expect(mocks.configure).toHaveBeenCalledWith({ projectId: 'p', userId: 'u' }, { clientId: 'id', clientSecret: 'secret' });
});
it.each(['https://evil.example', 'http://app.example', 'http://0.0.0.0:3000'])('recusa origem %s mesmo com headers encaminhados forjados', async origin => {
  setup();
  const response = await put(origin, { 'x-forwarded-host': 'app.example', 'x-forwarded-proto': 'https' });
  expect(response.status).toBe(403);
  expect(mocks.configure).not.toHaveBeenCalled();
});
it('recusa sec-fetch-site cross-site mesmo com Origin correspondente', async () => {
  setup();
  expect((await put('https://app.example', { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
  expect(mocks.configure).not.toHaveBeenCalled();
});
it('usa o domínio público no início OAuth, sem ampliar escopos', async () => {
  setup();
  const response = await POST(new Request('http://0.0.0.0:3000/api/assistant/bling-readonly?projectId=p', { method: 'POST', headers: { origin: 'https://app.example' } }));
  expect(response.status).toBe(200);
  expect(mocks.start).toHaveBeenCalledWith({ projectId: 'p', userId: 'u' }, 'https://app.example');
});
it('valida o callback OAuth e redireciona para o site público em vez do host interno', async () => {
  setup();
  const response = await callback(new Request('http://0.0.0.0:3000/api/assistant/bling-readonly/callback?state=p.' + 'a'.repeat(43) + '&code=c'));
  expect(mocks.finish).toHaveBeenCalledWith({ projectId: 'p', userId: 'u' }, expect.objectContaining({ origin: 'https://app.example' }));
  expect(response.headers.get('location')).toBe('https://app.example/assistente?blingReadonly=connected');
});
it('falha de forma controlada se a URL pública está inválida', async () => {
  setup(); vi.stubEnv('APP_BASE_URL', 'not-a-url');
  expect((await put('https://app.example')).status).toBe(503);
  expect(mocks.configure).not.toHaveBeenCalled();
});
it('exige URL pública configurada em produção, sem confiar em x-forwarded-host', async () => {
  setup(); vi.stubEnv('NODE_ENV','production'); vi.stubEnv('APP_BASE_URL','');
  const response=await put('https://app.example',{'x-forwarded-host':'app.example','x-forwarded-proto':'https'});
  expect(response.status).toBe(503);
  expect(mocks.configure).not.toHaveBeenCalled();
});
it('mantém funcionamento local sem APP_BASE_URL e sem headers de proxy',async()=>{
  setup(); vi.stubEnv('APP_BASE_URL','');
  const response=await PUT(new Request('http://localhost:3002/api/assistant/bling-readonly?projectId=p',{method:'PUT',headers:{origin:'http://localhost:3002','content-type':'application/json'},body:JSON.stringify({clientId:'id',clientSecret:'secret'})}));
  expect(response.status).toBe(200);
});
