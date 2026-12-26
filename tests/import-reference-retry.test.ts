import { afterEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/crm/route";

const mock = vi.hoisted(() => ({
  storage: new Map<string, Uint8Array>(), upload: vi.fn(), update: vi.fn(), find: vi.fn()
}));
vi.mock("@/lib/prisma", () => ({ prisma: {
  project: { findFirst: async () => ({ id: "demo" }) },
  productReview: { findFirst: mock.find, updateMany: mock.update }
} }));
vi.mock("@/lib/client-gate", () => ({ gateProjectMutation: async () => null }));
vi.mock("@/lib/image-normalize", () => ({
  normalizeForUpload: async (bytes: ArrayBuffer) => ({ bytes: new Uint8Array(bytes), ext: "jpg", contentType: "image/jpeg" })
}));
vi.mock("@/lib/supabase-storage", () => ({ uploadImage: mock.upload }));

afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); mock.storage.clear(); });

async function call(photos = ["um", "dois"]) {
  vi.stubEnv("CRM_API_SECRET", "test-local");
  const form = new FormData();
  form.set("projectId", "demo");
  form.set("row", JSON.stringify({ RowId: "row1", Nome: "Demo" }));
  for (const name of photos) form.append("photos", new File([name], name + ".jpg", { type: "image/jpeg" }));
  return (await POST(new Request("http://localhost/local-test", {
    method: "POST", body: form, headers: { authorization: "Bearer test-local" }
  }))).json();
}

const product = { id: "product", rowId: "row1", aiReferenceImages: null };

it("reaproveita a primeira referência se a segunda falhar, inclusive em outra ordem", async () => {
  mock.find.mockResolvedValue(product);
  mock.update.mockResolvedValue({ count: 1 });
  mock.upload.mockImplementation(async (path: string, bytes: Uint8Array) => {
    if (mock.upload.mock.calls.length === 2) throw new Error("interrupção simulada");
    mock.storage.set(path, bytes);
    return { publicUrl: path };
  });
  expect(await call()).toMatchObject({ photos: 0, warning: expect.any(String) });
  expect(mock.update).not.toHaveBeenCalled();
  const [first] = mock.storage.keys();
  expect(await call(["dois", "um"])).toMatchObject({ photos: 2 });
  const { where, data } = mock.update.mock.calls[0][0];
  expect(where).toMatchObject({ id: "product", projectId: "demo", aiReferenceImages: null });
  const urls = JSON.parse(data.aiReferenceImages);
  expect(urls[1]).toBe(first);
  expect(new Set(urls)).toEqual(new Set(mock.storage.keys()));
  expect(mock.storage.size).toBe(2);
});

it("preserva referências existentes e não substitui as de uma edição concorrente", async () => {
  mock.find.mockResolvedValueOnce({ ...product, aiReferenceImages: '["original"]' }).mockResolvedValue(product);
  expect(await call()).toMatchObject({ photos: 0 });
  expect(mock.upload).not.toHaveBeenCalled();
  mock.upload.mockImplementation(async (path: string) => ({ publicUrl: path }));
  mock.update.mockResolvedValue({ count: 0 });
  expect(await call()).toMatchObject({ photos: 0, warning: expect.any(String) });
});
