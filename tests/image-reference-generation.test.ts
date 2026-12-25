import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const mock = vi.hoisted(() => ({
  product: vi.fn(), project: vi.fn(), find: vi.fn(), update: vi.fn(), updateMany: vi.fn(), removeMany: vi.fn(), upsert: vi.fn(), upload: vi.fn(), removeFile: vi.fn(), normalize: vi.fn(), session: vi.fn(), access: vi.fn(), token: vi.fn(), gate: vi.fn()
}));
vi.mock("@/lib/prisma", () => { const p:any = { productReview: { findUnique: mock.product, updateMany: vi.fn() }, project: { findUnique: mock.project }, productImage: { findUnique: mock.find, update: mock.update, updateMany: mock.updateMany, deleteMany: mock.removeMany, upsert: mock.upsert }, productImageRevision:{upsert:vi.fn(async()=>({}))} };p.$transaction=async(fn:any)=>fn(p);return{prisma:p};});
vi.mock("@/lib/session", () => ({ getSessionUser: mock.session }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: mock.access }));
vi.mock("@/lib/client-gate", () => ({ gateProjectMutation: mock.gate }));
vi.mock("@/lib/auth-token", () => ({ verifyToken: mock.token }));
vi.mock("@/lib/client-consume", () => ({ maybeConsumeCredit: vi.fn() }));
vi.mock("@/lib/supabase-storage", () => ({ uploadImage: mock.upload, deleteImage: mock.removeFile }));
vi.mock("@/lib/image-budget", () => ({ imageBudget: () => 1000, normalizeUploadedImage: mock.normalize, imageFormatMeta: () => ({ ext: "jpg", contentType: "image/jpeg" }) }));
vi.mock("@/lib/image-fidelity-check", () => ({ checkImageFidelity: vi.fn() }));
import { PATCH } from "@/app/api/products/[id]/images/route";
import { POST as claim } from "@/app/api/images/claim/route";
import { POST as upload } from "@/app/api/images/upload/route";
import { imageGenerationToken } from "@/lib/image-generation-token";
const slot = "5-referencia-1", params = { params: Promise.resolve({ id: "p1" }) };
let image: { id: string; status: string; updatedAt: Date; storagePath: string | null; ideaBrief: string | null; generationId:string|null;publicUrl:string|null };
const request = (path: string, body: unknown) => new NextRequest(`http://localhost/api/${path}?token=t`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const sendClaim = (body: Record<string, unknown> = {}) => claim(request("images/claim", { productId: "p1", slot, claimTokenVersion: 1, imageEditVersion: 2, generationId: image.generationId, ...body }));
const sendUpload = (body: Record<string, unknown> = {}) => upload(request("images/upload", { productId: "p1", slot, claimToken: imageGenerationToken(image), generationId:image.generationId, imageBase64: "YQ==", ...body }));
beforeEach(() => {
  vi.resetAllMocks();
  image = { id: "img", status: "generating", updatedAt: new Date(), storagePath: "old.jpg", ideaBrief: null, generationId:"generate:current",publicUrl:"https://cdn/old.jpg" };
  mock.product.mockResolvedValue({ id: "p1", projectId: "project", project: { erp: "bling", imageSet: "padrao", owner: { clientAccountId: null } } });
  mock.project.mockResolvedValue({ id: "project", ownerId: "u" });
  mock.session.mockResolvedValue({ id: "u", email: "u@example.com" }); mock.access.mockResolvedValue(true);
  mock.token.mockResolvedValue({ scope: "robot", projectId: "project" }); mock.gate.mockResolvedValue(null);
  mock.find.mockImplementation(async () => ({ ...image })); mock.updateMany.mockResolvedValue({ count: 1 }); mock.removeMany.mockResolvedValue({ count: 1 });
  mock.normalize.mockResolvedValue({ format: "jpeg", bytes: new Uint8Array([1]) }); mock.upload.mockResolvedValue({ publicUrl: "https://cdn/new.jpg" });
});
it("cancela somente a referência selecionada em fila/geração sem aprovar o resultado", async () => {
  const response = await PATCH(request("products/p1/images", { slot, status: "cancelled" }), params);
  expect(response.status).toBe(200);
  expect(mock.updateMany).toHaveBeenCalledWith({ where: { id: "img", status: { in: ["queued", "generating", "rejected"] } }, data: expect.objectContaining({ status: "cancelled", publicUrl: null }) });
});
it("não cancela as fotos obrigatórias nem uma referência já concluída", async () => {
  expect((await PATCH(request("products/p1/images", { slot: "1-fundo-branco", status: "cancelled" }), params)).status).toBe(400);
  mock.updateMany.mockResolvedValue({ count: 0 });
  expect((await PATCH(request("products/p1/images", { slot, status: "cancelled" }), params)).status).toBe(409);
});
it("confere sessão, projeto e cota antes de cancelar", async () => {
  mock.session.mockResolvedValueOnce(null); expect((await PATCH(request("products/p1/images", { slot, status: "cancelled" }), params)).status).toBe(401);
  mock.access.mockResolvedValueOnce(false); expect((await PATCH(request("products/p1/images", { slot, status: "cancelled" }), params)).status).toBe(403);
  mock.gate.mockResolvedValueOnce(new Response("blocked", { status: 402 })); expect((await PATCH(request("products/p1/images", { slot, status: "cancelled" }), params)).status).toBe(402);
  expect(mock.updateMany).not.toHaveBeenCalled();
});
it("não reivindica novamente uma geração cancelada", async () => {
  image.status = "cancelled"; expect(await (await sendClaim()).json()).toMatchObject({ claimed: false }); expect(mock.updateMany).not.toHaveBeenCalled();
});
it("fornece uma versão exclusiva ao reivindicar a referência e disputa por compare-and-set", async () => {
  image.status = "queued";
  const result = await (await sendClaim()).json(); expect(result.claimed).toBe(true); expect(result.claimToken).toContain("img:");
  expect(mock.updateMany).toHaveBeenCalledWith({ where: { id: image.id, status: "queued", updatedAt: image.updatedAt, generationId:image.generationId }, data: { status: "generating", updatedAt: expect.any(Date),generationId:expect.any(String) } });
  mock.updateMany.mockResolvedValueOnce({ count: 0 }); expect(await (await sendClaim()).json()).toMatchObject({ claimed: false });
});
it("consulta cancelamento sem modificar a fila e não libera a geração seguinte", async () => {
  const token = imageGenerationToken(image);
  expect(await (await sendClaim({ check: true, claimToken: token })).json()).toMatchObject({ active: true });
  image.status = "cancelled"; expect(await (await sendClaim({ check: true, claimToken: token })).json()).toMatchObject({ active: false });
  image.status = "generating"; image.updatedAt = new Date(image.updatedAt.getTime() + 1);
  image.generationId="generate:new";
  expect(await (await sendClaim({ release: true, claimToken: token, generationId:"generate:old" })).json()).toMatchObject({ released: false }); expect(mock.removeMany).not.toHaveBeenCalled();
});
it("falha de geração devolve ideia aceita à fila em vez de perdê-la", async () => {
  image.ideaBrief = '{"texto":"Outra cena"}';
  expect(await (await sendClaim({ release: true, claimToken: imageGenerationToken(image) })).json()).toMatchObject({ released: true, queued: true });
  expect(mock.removeMany).not.toHaveBeenCalled();
});
it("impede robô antigo de iniciar referências sem suporte ao cancelamento", async () => {
  image.status = "queued"; expect(await (await sendClaim({ claimTokenVersion: undefined })).json()).toMatchObject({ claimed: false }); expect(mock.updateMany).not.toHaveBeenCalled();
});
it.each(["cancelled", "queued", "pending_review"])("recusa entrega atrasada com o slot %s antes de subir arquivo", async status => {
  image.status = status; expect((await sendUpload()).status).toBe(409); expect(mock.upload).not.toHaveBeenCalled(); expect(mock.upsert).not.toHaveBeenCalled();
});
it("não recria uma referência que foi removida nem aceita versão anterior", async () => {
  mock.find.mockResolvedValueOnce(null); expect((await sendUpload()).status).toBe(409);
  expect((await sendUpload({ claimToken: "img:antigo" })).status).toBe(409); expect(mock.upload).not.toHaveBeenCalled();
});
it("entrega só a versão reivindicada e usa arquivo exclusivo para evitar sobrescrever outra foto", async () => {
  expect((await sendUpload()).status).toBe(200);
  expect(mock.upload).toHaveBeenCalledWith(expect.stringMatching(/^project\/p1\/5-referencia-1-.+\.jpg$/), expect.any(Uint8Array), "image/jpeg");
  expect(mock.updateMany).toHaveBeenCalledWith({ where: { id: image.id, status: "generating", generationId:image.generationId }, data: expect.objectContaining({ status: "pending_review", publicUrl: "https://cdn/new.jpg" }) });
  expect(mock.removeFile).not.toHaveBeenCalledWith("old.jpg"); expect(mock.upsert).not.toHaveBeenCalled();
});
it("cancelar durante o upload não sobrescreve o slot e limpa apenas o arquivo desta tentativa", async () => {
  mock.updateMany.mockResolvedValue({ count: 0 });
  expect((await sendUpload()).status).toBe(409);
  expect(mock.removeFile).toHaveBeenCalledWith(mock.upload.mock.calls[0][0]); expect(mock.removeFile).not.toHaveBeenCalledWith("old.jpg"); expect(mock.upsert).not.toHaveBeenCalled();
});
