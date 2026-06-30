import { describe, it, expect, vi } from "vitest";
import { isBlockedIp, assertPublicHost, safeFetch, SsrfBlockedError } from "../lib/safe-fetch";

describe("isBlockedIp", () => {
  it("bloqueia faixas IPv4 internas", () => {
    for (const ip of [
      "127.0.0.1", "127.1.2.3", "10.0.0.5", "172.16.0.1", "172.31.255.255",
      "192.168.1.1", "169.254.169.254", "0.0.0.0", "100.64.0.1", "224.0.0.1", "255.255.255.255",
    ]) {
      expect(isBlockedIp(ip), ip).toBe(true);
    }
  });

  it("libera IPv4 publicos", () => {
    for (const ip of ["8.8.8.8", "1.1.1.1", "172.15.0.1", "172.32.0.1", "192.167.0.1", "100.63.0.1", "13.59.20.1"]) {
      expect(isBlockedIp(ip), ip).toBe(false);
    }
  });

  it("bloqueia IPv6 internos (e IPv4-mapped)", () => {
    for (const ip of ["::1", "::", "fe80::1", "fc00::1", "fd12:3456::1", "ff02::1", "::ffff:169.254.169.254", "::ffff:127.0.0.1", "::127.0.0.1"]) {
      expect(isBlockedIp(ip), ip).toBe(true);
    }
  });

  it("libera IPv6 publicos (incl. IPv4-mapped publico)", () => {
    for (const ip of ["2606:4700:4700::1111", "2001:4860:4860::8888", "::ffff:8.8.8.8"]) {
      expect(isBlockedIp(ip), ip).toBe(false);
    }
  });

  it("fail-closed: string que nao e IP valido e bloqueada", () => {
    for (const x of ["", "abc", "999.1.1.1", "1.2.3", "gggg::1"]) {
      expect(isBlockedIp(x), x).toBe(true);
    }
  });
});

describe("assertPublicHost", () => {
  it("aceita IP literal publico sem consultar DNS", async () => {
    const lookup = vi.fn(async () => [{ address: "1.1.1.1" }]);
    await expect(assertPublicHost("8.8.8.8", lookup)).resolves.toBeUndefined();
    expect(lookup).not.toHaveBeenCalled();
  });

  it("recusa IP literal interno", async () => {
    await expect(assertPublicHost("169.254.169.254")).rejects.toBeInstanceOf(SsrfBlockedError);
  });

  it("recusa hostname que resolve para IP interno", async () => {
    const lookup = vi.fn(async () => [{ address: "10.0.0.5" }]);
    await expect(assertPublicHost("evil.example.com", lookup)).rejects.toBeInstanceOf(SsrfBlockedError);
  });

  it("recusa se QUALQUER endereco resolvido for interno", async () => {
    const lookup = vi.fn(async () => [{ address: "8.8.8.8" }, { address: "127.0.0.1" }]);
    await expect(assertPublicHost("rebind.example.com", lookup)).rejects.toBeInstanceOf(SsrfBlockedError);
  });

  it("aceita hostname publico", async () => {
    const lookup = vi.fn(async () => [{ address: "8.8.8.8" }]);
    await expect(assertPublicHost("cdn.example.com", lookup)).resolves.toBeUndefined();
  });

  it("recusa quando o DNS nao resolve", async () => {
    const lookup = vi.fn(async () => []);
    await expect(assertPublicHost("nxdomain.example.com", lookup)).rejects.toBeInstanceOf(SsrfBlockedError);
  });
});

describe("safeFetch", () => {
  const ok = (status = 200, headers: Record<string, string> = {}) =>
    new Response("img", { status, headers });
  const publicLookup = async () => [{ address: "8.8.8.8" }];

  it("recusa scheme nao-http", async () => {
    const fetchImpl = vi.fn();
    await expect(safeFetch("file:///etc/passwd", {}, { fetchImpl })).rejects.toBeInstanceOf(SsrfBlockedError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("recusa host interno ANTES de chamar o fetch", async () => {
    const fetchImpl = vi.fn();
    await expect(safeFetch("http://127.0.0.1/x", {}, { fetchImpl })).rejects.toBeInstanceOf(SsrfBlockedError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("faz fetch com redirect:manual em host publico", async () => {
    const fetchImpl = vi.fn(async () => ok());
    const res = await safeFetch("http://cdn.example.com/a.png", {}, { fetchImpl, lookupImpl: publicLookup });
    expect(res.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect((fetchImpl.mock.calls[0] as unknown[])[1]).toMatchObject({ redirect: "manual" });
  });

  it("bloqueia redirect 3xx que aponta pra IP interno (metadata)", async () => {
    let lookups = 0;
    const lookupImpl = async () => { lookups++; return [{ address: "8.8.8.8" }]; };
    const fetchImpl = vi.fn(async () => ok(302, { location: "http://169.254.169.254/latest/meta-data/" }));
    await expect(safeFetch("http://cdn.example.com/a.png", {}, { fetchImpl, lookupImpl })).rejects.toBeInstanceOf(SsrfBlockedError);
    expect(fetchImpl).toHaveBeenCalledTimes(1); // seguiu 1 hop e barrou no destino interno
  });

  it("segue redirect entre hosts publicos e revalida cada hop", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(ok(301, { location: "http://cdn2.example.com/b.png" }))
      .mockResolvedValueOnce(ok(200));
    const res = await safeFetch("http://cdn1.example.com/a.png", {}, { fetchImpl, lookupImpl: publicLookup });
    expect(res.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("aborta com loop de redirects", async () => {
    const fetchImpl = vi.fn(async () => ok(302, { location: "http://cdn.example.com/loop" }));
    await expect(safeFetch("http://cdn.example.com/loop", {}, { fetchImpl, lookupImpl: publicLookup, maxRedirects: 3 }))
      .rejects.toBeInstanceOf(SsrfBlockedError);
    expect(fetchImpl).toHaveBeenCalledTimes(4); // hops 0..3
  });
});
