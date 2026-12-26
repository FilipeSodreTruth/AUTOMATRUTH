import { expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { handleReview, projectProgress, reviewView, type Actor } from "@/lib/review";

const local = /^postgresql:\/\/mock@localhost:56379\/precomulti\?host=\/tmp\/precomulti\.\w+$/.test(process.env.DATABASE_URL ?? "");

it.runIf(local)("separa os rascunhos, entrega o lote à equipe e volta para o gestor antes do cliente", async () => {
  const user = await prisma.user.create({ data: { email: crypto.randomUUID()+"@example.invalid", passwordHash:"disabled" } });
  const { id: projectId } = await prisma.project.create({ data: { name:"Teste", ownerId:user.id, baseOnly:true } });
  const url = "https://example.invalid/foto.jpg";
  const product = await prisma.productReview.create({ data: { projectId, rowId:"1", ownImages:JSON.stringify([url]),
    originalName:"Garrafa", aiGenerations:{create:{status:"ai_approved",titleSeo:"Garrafa"}} } });
  const run = async (role:Actor["role"], action:string, extra:object = {}) => handleReview(projectId, {role,name:role},
    new Request("http://localhost/acoes",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,...extra})}));
  const note = { productId:product.id, target:"titulo", text:"Ajustar capacidade" };
  const phase = async () => (await projectProgress([projectId]))[0];
  expect((await run("cliente","note",note)).status).toBe(409);
  await run("gestor","note",{...note,text:"Mensagem interna"});
  const internal = (await reviewView(projectId,"gestor")).notes[0];
  await run("equipe","resolve",{id:internal.id});
  expect((await run("gestor","approve")).ok).toBe(true);
  expect((await reviewView(projectId,"cliente")).notes).toHaveLength(0);
  expect((await run("cliente","note",{...note,productId:"outro"})).status).toBe(404);
  expect((await run("cliente","note",{...note,target:"foto",photoUrl:"https://example.invalid/errada"})).status).toBe(409);
  expect((await run("cliente","note",note)).ok).toBe(true);
  const draft = (await reviewView(projectId,"cliente")).notes[0];
  expect((await phase()).openNotes).toBe(0);
  expect((await reviewView(projectId,"equipe")).notes.map(n=>n.id)).toEqual([internal.id]);
  expect((await run("equipe","resolve",{id:draft.id})).ok).toBe(false);
  expect((await run("cliente","approve")).status).toBe(409);
  await run("cliente","remove",{id:draft.id});
  expect((await run("cliente","return")).status).toBe(409);
  await run("cliente","note",note);
  await run("cliente","note",{...note,target:"foto",photoUrl:url,text:"Trocar fundo"});
  expect((await run("cliente","return",{ids:[draft.id]})).status).toBe(409);
  await prisma.productReview.update({where:{id:product.id},data:{ownImages:"[]"}});
  expect((await run("cliente","return")).status).toBe(409);
  await prisma.productReview.update({where:{id:product.id},data:{ownImages:JSON.stringify([url])}});
  const responses = await Promise.all([run("cliente","return"),run("cliente","return")]);
  expect(responses.map(r=>r.status).sort()).toEqual([200,409]);
  expect(await phase()).toMatchObject({openNotes:2,phase:"cliente_ajustes"});
  const sent = (await reviewView(projectId,"equipe")).notes.filter(n=>n.origin==="cliente");
  expect(sent).toHaveLength(2);
  expect(sent.find(n=>n.target==="foto")?.photoUrl).toBe(url);
  expect((await run("cliente","remove",{id:sent[0].id})).status).toBe(409);
  expect((await run("cliente","resolve",{id:sent[0].id})).ok).toBe(false);
  for(const n of sent) expect((await run("equipe","resolve",{id:n.id})).ok).toBe(true);
  expect((await phase()).phase).toBe("revisao");
  expect((await run("cliente","approve")).status).toBe(409);
  expect((await run("gestor","approve")).ok).toBe(true);
  expect((await run("cliente","approve")).ok).toBe(true);
  expect((await phase()).phase).toBe("cliente_aprovado");
  expect(await prisma.portalPriceDecision.count({ where: { approval: { projectId } } })).toBe(0);
});
