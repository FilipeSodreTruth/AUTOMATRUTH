#!/usr/bin/env node
// Relatorio de uso do Codex: le os arquivos de sessao em ~/.codex/sessions e
// mostra (1) o estado dos limites de taxa da assinatura - a janela de 5h e a
// semanal - e (2) o consumo de tokens por dia, marcando as sessoes de geracao
// de imagem. Roda na maquina do cliente (os dados ficam la). Sem custo por
// imagem: na assinatura ChatGPT/Codex o "gasto" e o % das janelas de limite.
//
// Uso:
//   node scripts/codex-usage-report.mjs            # ultimos 7 dias
//   node scripts/codex-usage-report.mjs --days 30  # ultimos 30 dias
//   node scripts/codex-usage-report.mjs --all      # tudo
//   node scripts/codex-usage-report.mjs --json      # saida em JSON

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) { out[key] = true; }
      else { out[key] = next; i++; }
    }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const days = args.all ? Infinity : Number(args.days || 7);
const asJson = Boolean(args.json);

const home = process.env.CODEX_HOME || join(homedir(), ".codex");
const sessionsDir = join(home, "sessions");
if (!existsSync(sessionsDir)) {
  console.error(`Nao encontrei ${sessionsDir}. O Codex ja foi usado nesta maquina?`);
  process.exit(1);
}

const cutoffMs = days === Infinity ? 0 : Date.now() - days * 24 * 60 * 60 * 1000;

// Lista recursiva de .jsonl, filtrando por data de modificacao.
function listSessionFiles(dir, acc = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) listSessionFiles(p, acc);
    else if (entry.name.endsWith(".jsonl")) {
      try { if (statSync(p).mtimeMs >= cutoffMs) acc.push(p); } catch { /* ignora */ }
    }
  }
  return acc;
}

// Conta os PNGs gerados por sessao: a pasta generated_images/<uuid-da-sessao>
// existe SOMENTE quando aquela sessao gerou imagem (sinal confiavel).
const generatedDir = join(home, "generated_images");
function pngCount(uuid) {
  const dir = join(generatedDir, uuid);
  if (!existsSync(dir)) return 0;
  try { return readdirSync(dir).filter((n) => /\.png$/i.test(n)).length; } catch { return 0; }
}
const sessionUuid = (file) => (file.match(/([0-9a-f-]{36})\.jsonl$/i) || [])[1] || "";

const files = listSessionFiles(sessionsDir);
const sessions = [];
let latestRate = null; // estado mais recente dos limites de taxa
let latestRateTs = 0;

for (const file of files) {
  let text;
  try { text = readFileSync(file, "utf8"); } catch { continue; }

  let lastUsage = null;     // total_token_usage do ultimo token_count
  let startTs = null;

  for (const line of text.split("\n")) {
    if (!line) continue;
    let ev;
    try { ev = JSON.parse(line); } catch { continue; }
    if (!startTs && ev.timestamp) startTs = Date.parse(ev.timestamp);
    const info = ev?.payload?.info;
    if (ev?.payload?.type === "token_count" && info?.total_token_usage) {
      lastUsage = info.total_token_usage;
      const rl = ev.payload.rate_limits;
      const ts = ev.timestamp ? Date.parse(ev.timestamp) : 0;
      if (rl && ts >= latestRateTs) { latestRate = rl; latestRateTs = ts; }
    }
  }

  if (lastUsage) {
    const pngs = pngCount(sessionUuid(file));
    sessions.push({
      file,
      startTs: startTs || statSync(file).mtimeMs,
      isImage: pngs > 0,
      pngs,
      total: lastUsage.total_tokens || 0,
      input: lastUsage.input_tokens || 0,
      cached: lastUsage.cached_input_tokens || 0,
      output: lastUsage.output_tokens || 0,
    });
  }
}

sessions.sort((a, b) => a.startTs - b.startTs);

// Agrega por dia.
const byDay = new Map();
for (const s of sessions) {
  const day = new Date(s.startTs).toISOString().slice(0, 10);
  const d = byDay.get(day) || { day, total: 0, sessions: 0, images: 0, imageTokens: 0 };
  d.total += s.total;
  d.sessions += 1;
  if (s.isImage) { d.images += s.pngs; d.imageTokens += s.total; }
  byDay.set(day, d);
}
const dayRows = [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));

const totalTokens = sessions.reduce((n, s) => n + s.total, 0);
const totalImages = sessions.reduce((n, s) => n + s.pngs, 0);
const imageSessions = sessions.filter((s) => s.isImage).length;
const imageTokens = sessions.filter((s) => s.isImage).reduce((n, s) => n + s.total, 0);

if (asJson) {
  console.log(JSON.stringify({ rateLimits: latestRate, totals: { sessions: sessions.length, totalTokens, totalImages, imageTokens }, byDay: dayRows }, null, 2));
  process.exit(0);
}

// ---- Saida formatada ----
const fmt = (n) => n.toLocaleString("pt-BR");
const bar = (value, max, width = 28) => "█".repeat(Math.round((max ? value / max : 0) * width)).padEnd(width, "·");
function untilStr(resetsAtSec) {
  if (!resetsAtSec) return "";
  const ms = resetsAtSec * 1000 - Date.now();
  if (ms <= 0) return "ja resetou";
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  return h > 0 ? `reseta em ${h}h${String(m).padStart(2, "0")}` : `reseta em ${m}min`;
}

console.log("\n════════ USO DO CODEX ════════\n");

if (latestRate) {
  const p = latestRate.primary;
  const s = latestRate.secondary;
  console.log(`Plano: ${latestRate.plan_type || "-"}   (leitura mais recente: ${new Date(latestRateTs).toLocaleString("pt-BR")})\n`);
  if (p) {
    console.log(`Janela de ${Math.round(p.window_minutes / 60)}h (a "sessao"):`);
    console.log(`  [${bar(p.used_percent, 100)}] ${p.used_percent}%   ${untilStr(p.resets_at)}`);
  }
  if (s) {
    console.log(`Janela semanal (${Math.round(s.window_minutes / 1440)} dias):`);
    console.log(`  [${bar(s.used_percent, 100)}] ${s.used_percent}%   ${untilStr(s.resets_at)}`);
  }
  console.log("");
} else {
  console.log("(sem dados de limite de taxa nas sessoes lidas)\n");
}

const maxDayTokens = Math.max(1, ...dayRows.map((d) => d.total));
console.log(`Tokens por dia (ultimos ${days === Infinity ? "todos os" : days} dias):`);
for (const d of dayRows) {
  const imgGens = sessions.filter((s) => s.isImage && new Date(s.startTs).toISOString().slice(0, 10) === d.day).length;
  const imgNote = imgGens ? `  ${imgGens} geracoes` : "";
  console.log(`  ${d.day}  [${bar(d.total, maxDayTokens, 20)}] ${fmt(d.total).padStart(10)} tok  ${String(d.sessions).padStart(3)} sess${imgNote}`);
}

console.log("\n──────── Total no periodo ────────");
console.log(`  Sessoes:               ${fmt(sessions.length)}`);
console.log(`  Tokens (tudo):         ${fmt(totalTokens)}`);
console.log(`  Geracoes de imagem:    ${fmt(imageSessions)}  (${fmt(totalImages)} arquivos PNG; ~2 por geracao)`);
console.log(`  Tokens em imagens:     ${fmt(imageTokens)}  (~${imageSessions ? fmt(Math.round(imageTokens / imageSessions)) : 0} por geracao)`);
console.log("\n(Assinatura Codex: sem custo por imagem; o 'gasto' e o % das janelas acima.)\n");
