import Link from "next/link";
import { Check, FileText, Image as ImageIcon } from "lucide-react";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Kicker, Panel, StatTile } from "@/components/hud";
import { getSessionUser, isAdmin } from "@/lib/session";
import { carregarSnapshot } from "@/lib/report-snapshot-db";
import {
  calendarioPorDia,
  finalizadosDe,
  pessoasDaJanela,
  projetosDaJanela,
  eventosDaJanela,
  totaisDaJanela
} from "@/lib/report-snapshot";
import {
  janelaDoMes,
  mesAnterior,
  mesSeguinte,
  nomeDoMes,
  semanaAnterior,
  semanasDoMes,
  type Janela
} from "@/lib/semana";

export const dynamic = "force-dynamic";

const fmt = (n: number) => n.toLocaleString("pt-BR");
const PROJETOS_VISIVEIS = 10;
const DIAS = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"];

// Seta de comparacao com a janela anterior de mesma duracao.
function Delta({ atual, anterior }: { atual: number; anterior: number }) {
  const d = atual - anterior;
  if (anterior === 0 && atual === 0) return <span style={{ color: "var(--muted)" }}>—</span>;
  const cor = d > 0 ? "var(--ok)" : d < 0 ? "var(--danger)" : "var(--muted)";
  return (
    <span className="tabular-nums" style={{ color: cor }} title={`anterior: ${anterior}`}>
      {d > 0 ? "▲" : d < 0 ? "▼" : "="} {d === 0 ? "igual" : `${d > 0 ? "+" : ""}${fmt(d)}`}
    </span>
  );
}

export default async function RelatoriosPage({
  searchParams
}: {
  searchParams: Promise<{ mes?: string; semana?: string; user?: string; all?: string }>;
}) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!isAdmin(user)) redirect("/dashboard");

  const sp = await searchParams;
  const hoje = new Date();

  const mesMatch = /^(\d{4})-(\d{2})$/.exec(sp.mes || "");
  const ano = mesMatch ? Number(mesMatch[1]) : hoje.getUTCFullYear();
  const mes = mesMatch ? Number(mesMatch[2]) : hoje.getUTCMonth() + 1;
  const semanas = semanasDoMes(ano, mes);
  const mesJanela = janelaDoMes(ano, mes);

  // "semana=mes" = mes inteiro. Default: a semana corrente, se estiver neste mes.
  const semanaCorrente = semanas.find((s) => hoje >= s.de && hoje < s.ate);
  const semanaSel = sp.semana === "mes" ? null : semanas.find((s) => s.chave === sp.semana) ?? semanaCorrente ?? null;
  const janela: Janela = semanaSel ?? mesJanela;
  const anteriorMes = mesAnterior(ano, mes);
  const janelaAnterior: Janela = semanaSel ? semanaAnterior(semanaSel) : janelaDoMes(anteriorMes.ano, anteriorMes.mes);
  const rotuloJanela = semanaSel ? `semana de ${semanaSel.rotulo}` : `${nomeDoMes(mes)} inteiro`;
  const rotuloAnterior = semanaSel ? "semana anterior" : "mês anterior";

  const focusUser = sp.user?.trim() || null;
  const verTodos = sp.all === "1";

  // Leitura pesada cacheada (60s): trocar de semana nao volta ao banco.
  const snap = await carregarSnapshot();

  const totais = totaisDaJanela(snap, janela);
  const totaisAnterior = totaisDaJanela(snap, janelaAnterior);
  const projetos = projetosDaJanela(snap, janela);
  const pessoas = pessoasDaJanela(snap, janela, janelaAnterior);
  const porDia = calendarioPorDia(snap);
  // Intensidade do quadrado: o maior volume do dia entre as duas pontas.
  const maiorDia = Math.max(1, ...[...porDia.values()].map((d) => Math.max(d.descricoes, d.fotosAprov)));
  const eventos = eventosDaJanela(snap, janela);

  const semanasVisiveis = semanas.filter((s) => s.de <= hoje);
  const totaisPorSemana = new Map(semanasVisiveis.map((s) => [s.chave, totaisDaJanela(snap, s)]));
  const eventosPorSemana = new Map(semanasVisiveis.map((s) => [s.chave, eventosDaJanela(snap, s)]));

  const visiveis = verTodos ? projetos : projetos.slice(0, PROJETOS_VISIVEIS);
  const ocultos = projetos.length - visiveis.length;

  const url = (o: { mes?: string; semana?: string | null; user?: string | null; all?: string | null }) => {
    const partes = [`mes=${o.mes ?? `${ano}-${String(mes).padStart(2, "0")}`}`];
    const sem = o.semana !== undefined ? o.semana : semanaSel ? semanaSel.chave : "mes";
    if (sem) partes.push(`semana=${sem}`);
    const u = o.user !== undefined ? o.user : focusUser;
    if (u) partes.push(`user=${encodeURIComponent(u)}`);
    const a = o.all !== undefined ? o.all : verTodos ? "1" : null;
    if (a) partes.push("all=1");
    return `?${partes.join("&")}`;
  };

  const seguinte = mesSeguinte(ano, mes);
  const focoJanela = focusUser ? finalizadosDe(snap, focusUser, janela) : [];
  const focoTotal = focusUser ? finalizadosDe(snap, focusUser, null) : [];
  const focoProjetos = [...focoJanela.reduce((m, f) => m.set(f.nome, (m.get(f.nome) ?? 0) + 1), new Map<string, number>())]
    .sort((a, b) => b[1] - a[1]);

  return (
    <AppShell role={user.role}>
      <div className="mb-5">
        <Kicker>RELATÓRIO</Kicker>
        <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>Relatório de produtos</h1>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
          Cadastro finalizado = texto aprovado + quantidade de fotos exigida pelo projeto (4 nos projetos existentes, 6 nos novos). Semanas de segunda a domingo, horário de Brasília.
        </p>
      </div>

      {/* ===================== CALENDARIO ===================== */}
      <Panel variant="showcase" className="mb-6 p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold uppercase tracking-wide" style={{ color: "var(--ink)" }}>
            {nomeDoMes(mes)} de {ano}
          </h2>
          <div className="flex items-center gap-2">
            <Link href={url({ mes: `${anteriorMes.ano}-${String(anteriorMes.mes).padStart(2, "0")}`, semana: "mes" })}
              className="rounded-lg border px-3 py-1 text-sm" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
              ‹ {nomeDoMes(anteriorMes.mes)}
            </Link>
            <Link href={url({ semana: "mes" })}
              className="rounded-lg border px-3 py-1 text-sm font-semibold"
              style={!semanaSel
                ? { borderColor: "var(--neon)", color: "var(--neon)", background: "color-mix(in srgb, var(--neon) 12%, transparent)" }
                : { borderColor: "var(--line)", color: "var(--muted)" }}>
              Mês inteiro
            </Link>
            <Link href={url({ mes: `${seguinte.ano}-${String(seguinte.mes).padStart(2, "0")}`, semana: "mes" })}
              className="rounded-lg border px-3 py-1 text-sm" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
              {nomeDoMes(seguinte.mes)} ›
            </Link>
          </div>
        </div>

        {/* grade: coluna da semana (clicavel) + 7 dias */}
        <div className="overflow-x-auto">
          <div className="min-w-[640px]">
            <div className="grid gap-1" style={{ gridTemplateColumns: "7.5rem repeat(7, 1fr)" }}>
              <div />
              {DIAS.map((d) => (
                <div key={d} className="pb-1 text-center text-xs uppercase" style={{ color: "var(--muted)" }}>{d}</div>
              ))}

              {semanasVisiveis.map((s) => {
                const ativa = semanaSel?.chave === s.chave;
                const tot = totaisPorSemana.get(s.chave)!;
                return (
                  <div key={s.chave} className="contents">
                    <Link
                      href={url({ semana: s.chave })}
                      className="flex flex-col justify-center rounded-lg border px-2 py-2 text-xs"
                      style={ativa
                        ? { borderColor: "var(--neon)", background: "color-mix(in srgb, var(--neon) 12%, transparent)", color: "var(--neon)" }
                        : { borderColor: "var(--line)", color: "var(--muted)" }}
                    >
                      <span className="font-semibold">S{s.numero}</span>
                      <span className="flex items-center gap-1 tabular-nums" title="descrições geradas">
                        <FileText size={11} strokeWidth={2.5} /> {fmt(eventosPorSemana.get(s.chave)?.descricoes ?? 0)}
                      </span>
                      <span className="flex items-center gap-1 tabular-nums" title="fotos aprovadas">
                        <ImageIcon size={11} strokeWidth={2.5} /> {fmt(eventosPorSemana.get(s.chave)?.fotosAprov ?? 0)}
                      </span>
                      <span className="flex items-center gap-1 tabular-nums" style={{ color: "var(--green-text)" }} title="cadastros que fecharam">
                        <Check size={11} strokeWidth={3} /> {fmt(tot.cadastros)}
                      </span>
                    </Link>

                    {Array.from({ length: 7 }, (_, i) => {
                      const dia = new Date(s.de.getTime() + i * 86_400_000);
                      const local = new Date(dia.getTime() - 3 * 3_600_000);
                      const chaveDia = local.toISOString().slice(0, 10);
                      const doMes = local.getUTCMonth() + 1 === mes;
                      const futuro = dia > hoje;
                      const d = porDia.get(chaveDia) ?? { descricoes: 0, fotosAprov: 0, fecharam: 0 };
                      const volume = Math.max(d.descricoes, d.fotosAprov);
                      // Fundo neutro e discreto: o verde antigo brigava com os numeros.
                      const intensidade = volume ? 5 + Math.round(13 * (volume / maiorDia)) : 0;
                      return (
                        <div
                          key={chaveDia}
                          className="rounded-lg border p-2 text-right"
                          title={`${local.getUTCDate()}/${local.getUTCMonth() + 1} · ${d.descricoes} descrição(ões) gerada(s), ${d.fotosAprov} foto(s) aprovada(s), ${d.fecharam} cadastro(s) fechado(s)`}
                          style={{
                            borderColor: ativa ? "var(--neon)" : "var(--line)",
                            background: volume ? `color-mix(in srgb, var(--muted) ${intensidade}%, transparent)` : "transparent",
                            opacity: doMes && !futuro ? 1 : 0.35
                          }}
                        >
                          <div className="text-xs tabular-nums" style={{ color: "var(--muted)" }}>{local.getUTCDate()}</div>
                          {d.descricoes > 0 && (
                            <div className="flex items-center justify-end gap-1 text-sm font-bold leading-tight tabular-nums" style={{ color: "var(--ink)" }} title="descrições geradas">
                              <FileText size={12} strokeWidth={2.5} /> {fmt(d.descricoes)}
                            </div>
                          )}
                          {d.fotosAprov > 0 && (
                            <div className="flex items-center justify-end gap-1 text-sm font-bold leading-tight tabular-nums" style={{ color: "var(--info)" }} title="fotos aprovadas">
                              <ImageIcon size={12} strokeWidth={2.5} /> {fmt(d.fotosAprov)}
                            </div>
                          )}
                          {d.fecharam > 0 && (
                            <div className="flex items-center justify-end gap-1 text-[11px] leading-tight tabular-nums" style={{ color: "var(--green-text)" }} title="cadastros fechados">
                              <Check size={11} strokeWidth={3} /> {fmt(d.fecharam)}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        <p className="mt-3 text-xs" style={{ color: "var(--muted)" }}>
          Cada quadrado é um dia com as duas pontas do fluxo:{" "}
          <span className="inline-flex items-center gap-1 align-middle" style={{ color: "var(--ink)" }}>
            <FileText size={11} strokeWidth={2.5} /> descrições geradas
          </span>{" "}pela IA (o trabalho começando),{" "}
          <span className="inline-flex items-center gap-1 align-middle" style={{ color: "var(--info)" }}>
            <ImageIcon size={11} strokeWidth={2.5} /> fotos aprovadas
          </span>{" "}na revisão (o trabalho terminando) e{" "}
          <span className="inline-flex items-center gap-1 align-middle" style={{ color: "var(--green-text)" }}>
            <Check size={11} strokeWidth={3} /> cadastros que fecharam
          </span>. Um produto gerado no domingo e aprovado na segunda aparece nos dois dias, em cada linha.
          Clique na etiqueta da semana para filtrar a página.
        </p>
      </Panel>

      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <StatTile label={`Cadastros fechados · ${rotuloJanela}`} value={fmt(totais.cadastros)} sub={`${fmt(totaisAnterior.cadastros)} na ${rotuloAnterior}`} showcase accent />
        <StatTile label="Descrições geradas" value={fmt(eventos.descricoes)} sub={rotuloJanela} showcase />
        <StatTile label="Fotos aprovadas" value={fmt(eventos.fotosAprov)} sub={rotuloJanela} showcase />
        <StatTile label="Projetos" value={fmt(totais.projetos)} sub="com cadastro fechado" showcase />
        <StatTile label="Pessoas" value={fmt(totais.pessoas)} sub="que produziram" showcase />
      </div>

      {focusUser ? (
        <Panel variant="flat" className="p-5">
          <div className="mb-4 flex items-baseline justify-between gap-3">
            <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>
              <span style={{ color: "var(--neon)" }}>{focusUser}</span>
              <span className="ml-2 text-xs font-normal" style={{ color: "var(--muted)" }}>
                {fmt(focoJanela.length)} na {rotuloJanela} · {fmt(focoTotal.length)} no total
              </span>
            </h2>
            <Link href={url({ user: null })} className="shrink-0 text-xs underline" style={{ color: "var(--muted)" }}>← ver todos</Link>
          </div>
          {focoProjetos.length ? (
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
                <tr><th className="pb-2">Projeto</th><th className="pb-2 text-right">Cadastros</th></tr>
              </thead>
              <tbody className="divide-y divide-[color:var(--line)]">
                {focoProjetos.map(([nome, n]) => (
                  <tr key={nome}>
                    <td className="py-2 font-medium" style={{ color: "var(--ink)" }}>{nome}</td>
                    <td className="py-2 text-right tabular-nums font-semibold" style={{ color: "var(--ink)" }}>{fmt(n)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-sm" style={{ color: "var(--muted)" }}>Nada finalizado na {rotuloJanela}.</p>
          )}
        </Panel>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr] lg:items-start">
          <Panel variant="flat" className="p-5">
            <div className="mb-1 flex items-baseline justify-between gap-3">
              <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Projetos na {rotuloJanela}</h2>
              <span className="shrink-0 text-xs" style={{ color: "var(--muted)" }}>{projetos.length} projetos</span>
            </div>
            <p className="mb-4 text-xs" style={{ color: "var(--muted)" }}>
              Tudo na linha é da semana escolhida: quanto foi feito de descrição e de foto, quantos cadastros
              fecharam, e onde o projeto chegou <strong>até o fim dessa semana</strong> — não hoje.
              Escolha outra semana e a barra volta ao que era naquele momento.
            </p>
            {visiveis.length ? (
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
                  <tr>
                    <th className="pb-2">Projeto</th>
                    <th className="pb-2">Dono</th>
                    <th className="w-32 pb-2 pl-3" title="cadastros prontos até o fim da semana escolhida">Progresso</th>
                    <th className="pb-2 text-right" title="cadastros que fecharam nesta semana">Cadastros</th>
                    <th className="pb-2 text-right" title="descrições geradas pela IA nesta semana">Descrições</th>
                    <th className="pb-2 text-right" title="fotos aprovadas na revisão nesta semana">Fotos</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color:var(--line)]">
                  {visiveis.map((r) => (
                    <tr key={r.chave}>
                      <td className="py-2 font-medium" style={{ color: "var(--ink)" }}>
                        {r.nome}
                        <span className="block text-xs font-normal" style={{ color: "var(--muted)" }}>
                          {fmt(r.acumulado)} de {fmt(r.importados)}{r.apagados > 0 ? ` · ${fmt(r.apagados)} apagados` : ""}
                        </span>
                      </td>
                      <td className="py-2 text-xs" style={{ color: "var(--muted)" }} title={r.dono ?? ""}>
                        {r.dono ? r.dono.split("@")[0] : "—"}
                      </td>
                      <td className="py-2 pl-3">
                        <div className="flex items-center gap-2">
                          <div className="h-2 w-full overflow-hidden rounded-full" style={{ background: "var(--line)" }}>
                            <div className="h-full rounded-full" style={{ width: `${r.pct}%`, background: r.pct >= 100 ? "var(--ok)" : "var(--neon)" }} />
                          </div>
                          <span className="w-9 shrink-0 text-right text-xs tabular-nums" style={{ color: "var(--muted)" }}>{r.pct}%</span>
                        </div>
                      </td>
                      <td className="py-2 text-right tabular-nums font-semibold" style={{ color: r.cadastros ? "var(--green-text)" : "var(--muted)" }}>{fmt(r.cadastros)}</td>
                      <td className="py-2 text-right tabular-nums" style={{ color: r.descricoes ? "var(--ink)" : "var(--muted)" }}>{fmt(r.descricoes)}</td>
                      <td className="py-2 text-right tabular-nums" style={{ color: r.fotos ? "var(--info)" : "var(--muted)" }}>{fmt(r.fotos)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhum projeto com movimento na {rotuloJanela}.</p>
            )}
            {(ocultos > 0 || verTodos) && (
              <Link href={url({ all: verTodos ? null : "1" })}
                className="mt-3 block border-t pt-3 text-center text-xs font-semibold"
                style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
                {verTodos ? "Ver menos" : `Ver mais ${ocultos} projeto${ocultos > 1 ? "s" : ""}`}
              </Link>
            )}
          </Panel>

          <Panel variant="showcase" className="p-5 lg:sticky lg:top-4">
            <h2 className="mb-1 text-base font-semibold" style={{ color: "var(--ink)" }}>Pessoas</h2>
            <p className="mb-4 text-xs" style={{ color: "var(--muted)" }}>{rotuloJanela} · clique no nome para ver o detalhe</p>
            {pessoas.length ? (
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase" style={{ borderColor: "var(--line)", color: "var(--muted)" }}>
                  <tr>
                    <th className="pb-2">Pessoa</th>
                    <th className="pb-2 text-right">Cad.</th>
                    <th className="pb-2 text-right">Proj.</th>
                    <th className="pb-2 text-right">vs {rotuloAnterior}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color:var(--line)]">
                  {pessoas.map((p) => (
                    <tr key={p.email}>
                      <td className="max-w-0 truncate py-2" title={p.email}>
                        <Link href={url({ user: p.email })} className="hover:underline" style={{ color: "var(--ink)" }}>
                          {p.email.split("@")[0]}
                        </Link>
                      </td>
                      <td className="py-2 text-right tabular-nums font-semibold" style={{ color: "var(--ink)" }}>{fmt(p.cadastros)}</td>
                      <td className="py-2 text-right tabular-nums" style={{ color: "var(--muted)" }}>{fmt(p.projetos)}</td>
                      <td className="py-2 text-right text-xs"><Delta atual={p.cadastros} anterior={p.anterior} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-sm" style={{ color: "var(--muted)" }}>Nada finalizado na {rotuloJanela}.</p>
            )}
          </Panel>
        </div>
      )}
    </AppShell>
  );
}
