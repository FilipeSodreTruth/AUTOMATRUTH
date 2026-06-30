// Guard anti-SSRF para QUALQUER fetch de URL fornecida pelo usuario (re-hospedagem
// de imagem por link, proxy de download). Antes de bater na rede, resolve o
// hostname por DNS e recusa se algum endereco cair em faixa interna (loopback,
// link-local/metadata, privada, etc.). Segue redirects MANUALMENTE, revalidando
// cada salto — um 3xx pra http://169.254.169.254 nao escapa.
//
// Residuo conhecido: DNS-rebinding (TOCTOU) — o `fetch` re-resolve o DNS e poderia
// pegar um IP diferente do validado. Mitiga-lo de verdade exige fixar o IP na
// conexao (dispatcher undici custom). Aqui aplicamos a defesa que a revisao pediu
// (resolver + recusar faixas internas + redirect manual), suficiente p/ o vetor real.

import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";

export class SsrfBlockedError extends Error {
  code = "SSRF_BLOCKED";
  constructor(reason: string) {
    super(`Destino bloqueado por seguranca (SSRF): ${reason}`);
    this.name = "SsrfBlockedError";
  }
}

export type LookupResult = { address: string };
export type LookupImpl = (hostname: string) => Promise<LookupResult[]>;

const defaultLookup: LookupImpl = async (hostname) => {
  const res = await dnsLookup(hostname, { all: true });
  return res.map((r) => ({ address: r.address }));
};

function ipv4ToBytes(ip: string): number[] | null {
  const m = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return null;
  const b = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  return b.every((n) => n >= 0 && n <= 255) ? b : null;
}

// Converte um IPv6 (com "::", zona %iface e IPv4 embutido) nos seus 16 bytes.
function ipv6ToBytes(ip: string): number[] | null {
  let s = ip;
  const pct = s.indexOf("%");
  if (pct !== -1) s = s.slice(0, pct); // remove zone id (fe80::1%eth0)
  if (!s.includes(":")) return null;

  // IPv4 embutido no ultimo grupo (ex.: ::ffff:1.2.3.4) -> vira 2 hextets.
  const lastSeg = s.slice(s.lastIndexOf(":") + 1);
  if (lastSeg.includes(".")) {
    const v4 = ipv4ToBytes(lastSeg);
    if (!v4) return null;
    const h1 = ((v4[0] << 8) | v4[1]).toString(16);
    const h2 = ((v4[2] << 8) | v4[3]).toString(16);
    s = s.slice(0, s.lastIndexOf(":") + 1) + `${h1}:${h2}`;
  }

  const halves = s.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 ? (halves[1] ? halves[1].split(":") : []) : null;

  let groups: string[];
  if (tail === null) {
    groups = head; // sem "::": precisa ter os 8 grupos
  } else {
    const missing = 8 - (head.length + tail.length);
    if (missing < 1) return null;
    groups = [...head, ...Array(missing).fill("0"), ...tail];
  }
  if (groups.length !== 8) return null;

  const bytes: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-fA-F]{1,4}$/.test(g)) return null;
    const n = parseInt(g, 16);
    bytes.push((n >> 8) & 0xff, n & 0xff);
  }
  return bytes;
}

function isBlockedIpv4Bytes([a, b]: number[]): boolean {
  if (a === 0) return true; // 0.0.0.0/8 "this network"
  if (a === 10) return true; // privada
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local (inclui 169.254.169.254 metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // privada
  if (a === 192 && b === 168) return true; // privada
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64/10
  if (a >= 224) return true; // multicast 224/4 + reservado 240/4 + broadcast
  return false;
}

function isBlockedIpv6Bytes(b: number[]): boolean {
  const allZero = (lo: number, hi: number) => b.slice(lo, hi).every((x) => x === 0);
  if (b.every((x) => x === 0)) return true; // :: unspecified
  if (allZero(0, 15) && b[15] === 1) return true; // ::1 loopback
  if (allZero(0, 10) && b[10] === 0xff && b[11] === 0xff) return isBlockedIpv4Bytes(b.slice(12)); // ::ffff:a.b.c.d
  if (allZero(0, 12)) return isBlockedIpv4Bytes(b.slice(12)); // ::a.b.c.d (IPv4-compat, deprecado)
  if (b[0] === 0xfe && (b[1] & 0xc0) === 0x80) return true; // fe80::/10 link-local
  if ((b[0] & 0xfe) === 0xfc) return true; // fc00::/7 unique-local
  if (b[0] === 0xff) return true; // ff00::/8 multicast
  return false;
}

// True se o IP (string) cai numa faixa que NAO deve ser alvo de fetch do servidor.
// Fail-closed: o que nao parsear como IP valido e tratado como bloqueado.
export function isBlockedIp(ip: string): boolean {
  const v4 = ipv4ToBytes(ip);
  if (v4) return isBlockedIpv4Bytes(v4);
  const v6 = ipv6ToBytes(ip);
  if (v6) return isBlockedIpv6Bytes(v6);
  return true;
}

// Resolve o hostname e lanca SsrfBlockedError se QUALQUER endereco for interno.
export async function assertPublicHost(hostname: string, lookupImpl: LookupImpl = defaultLookup): Promise<void> {
  const host = hostname.replace(/^\[|\]$/g, ""); // tira colchetes de IPv6 literal
  if (!host) throw new SsrfBlockedError("host vazio");

  let addresses: LookupResult[];
  if (isIP(host)) {
    addresses = [{ address: host }];
  } else {
    addresses = await lookupImpl(host).catch(() => []);
  }
  if (!addresses.length) throw new SsrfBlockedError(`sem DNS para ${host}`);
  for (const { address } of addresses) {
    if (isBlockedIp(address)) throw new SsrfBlockedError(`${host} -> ${address}`);
  }
}

export type SafeFetchOptions = {
  maxRedirects?: number;
  fetchImpl?: typeof fetch;
  lookupImpl?: LookupImpl;
};

// Igual ao fetch, mas: (1) so http/https, (2) valida o host (e cada redirect) contra
// faixas internas, (3) segue redirects manualmente. Lanca SsrfBlockedError se barrar.
export async function safeFetch(rawUrl: string, init: RequestInit = {}, opts: SafeFetchOptions = {}): Promise<Response> {
  const { maxRedirects = 5, fetchImpl = fetch, lookupImpl } = opts;
  let url = rawUrl;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new SsrfBlockedError(`URL invalida: ${url}`);
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new SsrfBlockedError(`scheme nao permitido: ${parsed.protocol}`);
    }
    await assertPublicHost(parsed.hostname, lookupImpl);

    const res = await fetchImpl(url, { ...init, redirect: "manual" });
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      url = new URL(location, url).toString(); // resolve Location relativa e revalida no proximo loop
      continue;
    }
    return res;
  }
  throw new SsrfBlockedError("redirects demais");
}
