import {afterEach, beforeEach, expect, test, vi} from "vitest";
import {newMeeting} from "@/lib/meeting-project";
import {GET, POST, DELETE} from "@/app/api/pre-venda/historico/route";
import {salesPlan} from "@/lib/meeting-comparison";

const {session, team, store} = vi.hoisted(()=>({
  session:vi.fn(), team:vi.fn(),
  store:{findFirst:vi.fn(),findMany:vi.fn(),create:vi.fn(),deleteMany:vi.fn()}
}));
vi.mock("@/lib/session",()=>({getSessionUser:session}));
vi.mock("@/lib/prisma",()=>({prisma:{team:{findFirst:team}, salesMeeting:store}}));
const req=(body?:unknown)=>new Request("http://localhost/api/pre-venda/historico"+(body?"":"?id=abc"),body?{
  method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)
}:{});
beforeEach(()=>{
  session.mockResolvedValue({id:"ana",role:"operador"});
  team.mockResolvedValue({id:"t",name:"Comercial"});
});
afterEach(()=>vi.resetAllMocks());
test("histórico recusa visitantes, clientes e usuários sem equipe ativa",async()=>{
  session.mockResolvedValueOnce(null).mockResolvedValueOnce({role:"cliente"});
  expect((await GET(req())).status).toBe(401);
  expect((await POST(req({}))).status).toBe(403);
  team.mockResolvedValueOnce(null);
  expect((await DELETE(req())).status).toBe(403);
  expect(store.deleteMany).not.toHaveBeenCalled();
});
test("valida a reunião e usa o time da sessão, ignorando autor e time do corpo",async()=>{
  expect((await POST(req(newMeeting()))).status).toBe(400);
  store.create.mockResolvedValue({id:"abc"});
  const data={...newMeeting(),client:"Loja",teamId:"outro",authorId:"outro"};
  expect((await POST(req(data))).status).toBe(201);
  expect(team.mock.calls[0][0].where).toMatchObject({active:true,members:{some:{id:"ana"}}});
  const saved=store.create.mock.calls[0][0].data;
  expect(saved).toMatchObject({authorId:"ana",teamId:"t",client:"Loja"});
  expect(JSON.parse(saved.payload)).not.toHaveProperty("teamId");
});
test("leitura por time, exclusão somente pelo autor e listagem sem o conteúdo completo",async()=>{
  store.findFirst.mockResolvedValue(null);
  expect((await GET(req())).status).toBe(404);
  expect(store.findFirst.mock.calls[0][0].where).toEqual({id:"abc",teamId:"t"});
  store.deleteMany.mockResolvedValue({count:0});
  expect((await DELETE(req())).status).toBe(404);
  expect(store.deleteMany.mock.calls[0][0].where).toEqual({id:"abc",teamId:"t",authorId:"ana"});
  store.findMany.mockResolvedValue([]);
  await GET(new Request("http://localhost/api/pre-venda/historico"));
  const query=store.findMany.mock.calls[0][0];
  expect(query.where.teamId).toBe("t");
  expect(query.select.payload).toBeUndefined();
});
test("plano comercial discrimina os quatro canais e não executa fórmulas do catálogo",()=>{
  const m=newMeeting();
  m.products[0].scenario.name='=1+2';
  const csv=salesPlan(m,[]);
  expect(csv.trim().split("\r\n")).toHaveLength(5);
  expect(csv).toContain("'=1+2");
  expect(csv).toContain("Confira os impostos");
  expect(csv).toContain("Amazon");
});

test("plano comercial arredonda a sobra de 18,915 como a tela e o PDF", () => {
  const meeting = newMeeting();
  Object.assign(meeting.fiscal, { mode: "manual", manual: "5" });
  Object.assign(meeting.products[0].scenario, { name: "Garrafa térmica", price: "69,90", cost: "25,00" });
  const quote = { free: true, weight: 450, total: 8.04, commission: 11.5, fee: 0, freight: 14.45 };
  const csv = salesPlan(meeting, [{ rows: { "69.9": quote }, options: {} }]);
  expect(csv.split("\r\n")[1]).toContain('"69,90";"18,92";"27,06"');
});
