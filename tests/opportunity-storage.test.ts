import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  deleteImage,
  deleteObject,
  createPrivateObjectIfAbsent,
  downloadPrivateObject,
  streamPrivateObject,
  uploadPrivateObject
} from "@/lib/supabase-storage";

const bucket = "opportunity-catalogs";
const path = "opportunities/project-1/batch-1/source.pdf";
const bytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]);

beforeEach(() => {
  vi.stubEnv("SUPABASE_URL", "https://project.supabase.co/rest/v1");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-secret");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("private opportunity storage", () => {
  it("cria objeto imutável somente se ausente e informa ownership da chamada", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("", { status: 201 }))
      .mockResolvedValueOnce(new Response("", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await createPrivateObjectIfAbsent(bucket, path, bytes, "application/pdf");

    expect(result).toEqual({ path, created: true });
    expect(fetchMock.mock.calls[1][1]).toEqual(expect.objectContaining({
      method: "POST",
      headers: expect.objectContaining({ "x-upsert": "false" })
    }));
  });

  it("trata conflict do objeto imutável como preexistente sem sobrescrever", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("", { status: 201 }))
      .mockResolvedValueOnce(new Response("already exists", { status: 409 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(createPrivateObjectIfAbsent(bucket, path, bytes, "application/pdf"))
      .resolves.toEqual({ path, created: false });
  });

  it("expoe o ReadableStream privado sem materializar o corpo", async () => {
    const upstream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2, 3]));
        controller.close();
      }
    });
    const remote = new Response(upstream, {
      status: 200,
      headers: { "content-type": "application/pdf", "content-length": "3" }
    });
    const arrayBuffer = vi.spyOn(remote, "arrayBuffer");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(remote));

    const result = await streamPrivateObject(bucket, path);

    expect(result).toEqual({ body: upstream, contentType: "application/pdf", contentLength: 3 });
    expect(arrayBuffer).not.toHaveBeenCalled();
  });

  it("baixa objeto privado autenticado e devolve bytes e content type", async () => {
    const objectBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46]);
    const fetchMock = vi.fn().mockResolvedValue(new Response(objectBytes, {
      status: 200,
      headers: { "content-type": "application/pdf" }
    }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await downloadPrivateObject(bucket, path, 10);

    expect(result).toEqual({ bytes: objectBytes, contentType: "application/pdf" });
    expect(fetchMock).toHaveBeenCalledWith(
      `https://project.supabase.co/storage/v1/object/authenticated/${bucket}/${path}`,
      {
        method: "GET",
        headers: {
          apikey: "service-secret",
          Authorization: "Bearer service-secret"
        }
      }
    );
  });

  it("rejeita download privado sem vazar credenciais ou corpo remoto", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("service-secret: detalhe interno", { status: 503 })));

    await expect(downloadPrivateObject(bucket, path, 10)).rejects.toThrow("Download privado falhou (503).");
    await expect(downloadPrivateObject(bucket, path, 10)).rejects.not.toThrow("service-secret");
  });

  it("interrompe download em bytes acima do limite solicitado", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2, 3]));
        controller.enqueue(new Uint8Array([4, 5, 6]));
        controller.close();
      }
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(stream, { status: 200 })));

    await expect(downloadPrivateObject(bucket, path, 5)).rejects.toThrow("Objeto privado excede o limite de 5 bytes.");
  });

  it("cria bucket privado e devolve somente o caminho opaco do objeto", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("", { status: 201 }))
      .mockResolvedValueOnce(new Response("", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await uploadPrivateObject(bucket, path, bytes, "application/pdf");

    expect(result).toEqual({ path });
    expect(fetchMock).toHaveBeenNthCalledWith(1, "https://project.supabase.co/storage/v1/bucket", {
      method: "POST",
      headers: {
        apikey: "service-secret",
        Authorization: "Bearer service-secret",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ id: bucket, name: bucket, public: false })
    });
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      `https://project.supabase.co/storage/v1/object/${bucket}/${path}`,
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ "Content-Type": "application/pdf" }),
        body: bytes
      })
    );
    expect(fetchMock.mock.calls.flatMap((call) => call).join(" ")).not.toContain("/object/public/");
  });

  it("torna privado um bucket preexistente antes do upload", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("already exists", { status: 409 }))
      .mockResolvedValueOnce(new Response("", { status: 200 }))
      .mockResolvedValueOnce(new Response("", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await uploadPrivateObject(bucket, path, bytes, "application/pdf");

    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      `https://project.supabase.co/storage/v1/bucket/${bucket}`,
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({ public: false })
      })
    );
  });

  it("deleteObject rejeita resposta HTTP sem sucesso", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("storage offline", { status: 500 })));

    await expect(deleteObject(path, bucket)).rejects.toThrow(
      "Delete no Storage falhou (500): storage offline"
    );
  });

  it("deleteImage preserva o comportamento legado silencioso", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("storage offline", { status: 500 })));

    await expect(deleteImage(path)).resolves.toBeUndefined();
  });
});
