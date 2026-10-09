# Medição de recursos durante abertura de Produtos

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Separar espera de dados, consumo de CPU e limitação do container na produção, cobrindo também a emissão da resposta após dados_concluidos.

**Architecture:** GET administrativo retorna uma fotografia de contadores cumulativos do processo e cgroup v2. Diagnóstico externo faz pares antes/depois da resposta completa HTML/RSC; diferenças incluem outros trabalhos concorrentes e nunca representam CPU exclusiva da requisição. Não modifica fluxo de Produtos.

**Tech Stack:** Next.js, Node process/perf_hooks/fs, Vitest, Linux cgroup v2.

## Global Constraints

- Somente leitura; nenhuma escrita no banco, configuração ou dados dos produtos.
- Rota autenticada, somente role admin, private no-store, force-dynamic, runtime nodejs.
- Resposta com lista fixa de números ou null; nunca expor ambiente, credenciais, URLs de banco, nomes de arquivos, PID, logs ou dados de clientes.
- Sem dependências novas, sem timers persistentes, sem alteração da interface.
- Cgroup não disponível ou arquivo inválido resulta em null, não em zero nem erro 500.
- Contadores são globais do processo/container, não exclusivos da requisição; comparar intervalos do mesmo processo. Não inferir ausência de contenção do host por ausência de throttling no cgroup.

### Task 1: Fotografia de recursos administrativa

**Files:** Create lib/runtime-diagnostics.ts; app/api/admin/runtime-diagnostics/route.ts; tests/runtime-diagnostics.test.ts; tests/admin-runtime-diagnostics-route.test.ts. Append HANDOFF.md. Do not edit unrelated files.

**Interfaces:** getRuntimeDiagnostics(): Promise<RuntimeDiagnostics>. JSON root route {ok:true, snapshot}. Snapshot fields: observedAtMs, uptimeMs, processStartedAtMs (stable module-level value Date.now()-process.uptime()*1000), cpuUserUs, cpuSystemUs, eventLoopActiveMs, eventLoopIdleMs, rssBytes, heapUsedBytes, heapTotalBytes; cgroup {usageUs,userUs,systemUs,periods,throttledPeriods,throttledUs,quotaUs,periodUs,memoryCurrentBytes,memoryMaxBytes}, all finite nonnegative numbers or null. Use process.cpuUsage(), process.memoryUsage(), performance.eventLoopUtilization(). Stable processStartedAtMs permits detecting different processes across snapshots without PID.

- [x] Write failing tests before implementation. Parser behavior: cpu.stat valid counters with additional unknown keys (unknown not exposed), absent files, malformed/negative/nonfinite values, cpu.max 'max 100000' -> quotaUs null and periodUs 100000, numeric quota, memory.max 'max' -> null. Mock fs only at I/O boundary so real parsing/output is tested.
- [x] Route tests: no session -> 401, operador/cliente -> 403, admin -> 200 snapshot; denied requests never call collector. All responses Cache-Control private, no-store. Collector failure -> generic 500 JSON with no raw exception leaked. Follow existing getSessionUser/isAdmin conventions.
- [x] Run focused tests and record RED failure because modules missing.
- [x] Implement smallest collector: fixed allowlist files /sys/fs/cgroup/cpu.stat, cpu.max, memory.current, memory.max; parallel readFile utf8 catch -> null. Strict numeric parsing, finite nonnegative safe integers for counters; omit unknown keys from payload. Take process metrics after async reads for paired sampling. No custom filesystem path or query-controlled options.
- [x] Implement route authorization before collection, no session/role side effects; export dynamic force-dynamic, runtime nodejs; generic Portuguese errors. No middleware public exception.
- [x] Run focused tests GREEN then full npm test, tsc --noEmit and npm run build once. Report counts and any existing warnings; full-suite output need not be pristine when pre-existing expected logs exist but unexpected errors require investigation.
- [x] Append HANDOFF with reason, limits and validation counts, self-review, commit only task files plus this plan.

### Production validation (controller, after review and deployment)

- [ ] Request task review, then broad final review; fix blocking findings through implementer.
- [ ] Publish via PR and passing CI, verify deployed BUILD_ID. Existing publication authorization applies.
- [ ] Run sequential alternating HTML/RSC requests to Comel and Ferrari, same authenticated admin session, no writes; record full response time, bytes, server spans where HTML supports them, paired snapshots, health probes and safe counter deltas. Reject pair if processStartedAtMs differs or counters regress.
- [ ] Compare resources to waits without claiming per-request attribution. Only propose next functional correction if new evidence identifies the responsible component; otherwise report exact remaining operational access requirement.
