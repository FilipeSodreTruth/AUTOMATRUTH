"use client";

import { History, Trash2, X } from "lucide-react";
import { useRef, useState } from "react";
import { readMeeting, type Meeting } from "@/lib/meeting-project";
import { Button, Input } from "./ui";

type Entry = { key: string; name: string; cnpj: string; total: number; at: number; author?: string; mine?: boolean };

export function MeetingHistory({
  owner,
  data,
  resume
}: {
  owner: string;
  data: Meeting;
  resume: (meeting: Meeting) => boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [message, setMessage] = useState("");
  const [query, setQuery] = useState("");
  const prefix = "truth:pre-venda:" + encodeURIComponent(owner) + ":";
  const lead = data.client.trim() || data.cnpj.trim();
  const [shared, setShared] = useState(false);
  const [team, setTeam] = useState("");
  const [busy, setBusy] = useState(false);
  const current = useRef<AbortController | null>(null);
  async function remote(action: "list" | "share" | "open" | "remove", key = "") {
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    const {signal} = controller;
    const api = async (method = "GET", id = "") => {
      const res = await fetch("/api/pre-venda/historico" + (id ? "?id="+encodeURIComponent(id) : ""), {
        signal, method, cache:"no-store",
        ...(method === "POST" ? {headers:{"Content-Type":"application/json"},body:JSON.stringify(data)} : {})
      });
      const json = await res.json().catch(()=>null);
      signal.throwIfAborted();
      if (!res.ok || !json?.ok) throw new Error(json?.error || "Histórico da equipe indisponível.");
      return json;
    };
    setMessage("");
    setBusy(true);
    try {
      if (action === "open") {
        const copy = await api("GET",key);
        if (resume(readMeeting(JSON.stringify(copy.meeting)))) dialog.current?.close();
        return;
      }
      if (action === "share") await api("POST");
      if (action === "remove") await api("DELETE", key);
      const result = await api();
      setTeam(result.team);
      setEntries(result.entries);
      setQuery("");
      if (action === "share") setMessage("Cópia compartilhada com a equipe.");
      if (action === "remove") setMessage("Cópia excluída.");
    } catch (e) {
      if (!signal.aborted) setMessage(e instanceof Error ? e.message : "Não foi possível acessar a equipe.");
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  function switchHistory(next:boolean) {
    current.current?.abort();
    setShared(next);
    setTeam("");
    setEntries([]);
    setQuery("");
    setMessage("");
    setBusy(false);
    if (next) return void remote("list");
    try { refresh(); } catch { setMessage("Armazenamento indisponível neste navegador."); }
  }
  function refresh() {
    const list: Entry[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(prefix)) continue;
      const at = Number(key.slice(prefix.length).split(":")[0]);
      try {
        const saved = readMeeting(localStorage.getItem(key) || "");
        list.push({
          key,
          name: saved.client || saved.cnpj,
          cnpj: saved.cnpj,
          total: saved.products.length,
          at
        });
      } catch {
        list.push({ key, name: "Registro inválido", cnpj: "", total: 0, at });
      }
    }
    setEntries(list.sort((a, b) => b.at - a.at));
  }
  function save() {
    try {
      const raw = JSON.stringify(readMeeting(JSON.stringify(data)));
      localStorage.setItem(prefix + Date.now() + ":" + crypto.randomUUID(), raw);
      refresh();
      setQuery("");
      setMessage("Simulação salva neste navegador.");
    } catch {
      setMessage(
        "Não foi possível salvar. Confira os campos e o espaço do navegador ou use Arquivo para baixar a reunião."
      );
    }
  }
  const term = query.trim().toLocaleLowerCase("pt-BR");
  const visible = entries.filter(
    (e) =>
      e.name.toLocaleLowerCase("pt-BR").includes(term) ||
      (/^[\d.\/-]+$/.test(term) && e.cnpj.replace(/\D/g, "").includes(term.replace(/\D/g, "")))
  );
  return (
    <>
      <Button
        variant="ghost"
        className="px-3"
        onClick={() => {
          switchHistory(false);
          dialog.current?.showModal();
        }}
      >
        <History size={16} />
        Histórico
      </Button>
      <dialog
        ref={dialog}
        onClose={() => current.current?.abort()}
        aria-label="Histórico de reuniões"
        className="m-auto w-[min(94vw,580px)] space-y-4 rounded-card border border-line bg-panel p-5 text-ink backdrop:bg-[var(--overlay)]"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Histórico de reuniões</h2>
          <Button variant="ghost" aria-label="Fechar histórico" onClick={() => dialog.current?.close()}>
            <X size={18} />
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant={shared ? "ghost" : undefined} aria-pressed={!shared} onClick={()=>switchHistory(false)}>Neste navegador</Button>
          <Button variant={shared ? undefined : "ghost"} aria-pressed={shared} onClick={()=>switchHistory(true)}>Minha equipe</Button>
        </div>
        <p className="text-sm text-muted">
          {shared ? team && <>As 100 últimas cópias de <b>{team}</b>. Ao compartilhar, todos da equipe poderão ver cliente, CNPJ, custos e margens. Cada envio cria uma nova cópia. </> :
            "As reuniões locais ficam neste navegador, neste dispositivo. "}
          Ao retomar, o simulador atualiza as tarifas e mantém os preços observados. Para atualizar os anúncios, refaça a busca.
        </p>
        <Button disabled={!lead || busy || (shared && !team)} onClick={shared ? ()=>remote("share") : save}>
          {busy ? "Aguarde…" : shared ? "Compartilhar cópia" : "Salvar simulação atual"}
        </Button>
        {!lead && <p className="text-xs text-muted">Informe o cliente ou CNPJ em Empresa para salvar.</p>}
        {message && (
          <p role="status" className="text-sm">
            {message}
          </p>
        )}
        <Input
          placeholder="Buscar cliente ou CNPJ"
          aria-label="Buscar cliente ou CNPJ"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <ul className="max-h-[45vh] divide-y divide-line overflow-auto">
          {!busy && !message && !visible.length && <li className="py-3 text-sm text-muted">Nenhuma reunião encontrada.</li>}
          {visible.map((e) => (
            <li key={e.key} className="flex items-center gap-2 py-2">
              <button
                className="focus-ring flex-1 break-words text-left text-sm hover:text-green-text"
                disabled={busy || !e.total}
                onClick={() => {
                  try {
                    if (shared) return void remote("open", e.key);
                    const saved = readMeeting(localStorage.getItem(e.key) || "");
                    if (resume(saved)) dialog.current?.close();
                  } catch {
                    setMessage("Não foi possível abrir este registro.");
                  }
                }}
              >
                <b>{e.name}</b>
                <span className="block text-xs text-muted">
                  {e.author && e.author + " · "}{new Date(e.at).toLocaleString("pt-BR")} · {e.total}{" "}
                  {e.total === 1 ? "produto" : "produtos"}
                </span>
              </button>
              {(!shared || e.mine) && <Button
                disabled={busy}
                variant="ghost"
                aria-label={"Excluir reunião de " + e.name}
                onClick={() => {
                  if (!window.confirm("Excluir esta reunião de " + e.name + (shared ? " do histórico da equipe?" : " do histórico local?"))) return;
                  if (shared) return void remote("remove",e.key);
                  try {
                    localStorage.removeItem(e.key);
                    refresh();
                    setMessage("Registro excluído.");
                  } catch {
                    setMessage("Não foi possível excluir.");
                  }
                }}
              >
                <Trash2 size={15} />
              </Button>}
            </li>
          ))}
        </ul>
      </dialog>
    </>
  );
}
