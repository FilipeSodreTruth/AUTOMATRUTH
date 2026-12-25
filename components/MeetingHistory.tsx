"use client";

import { History, Trash2, X } from "lucide-react";
import { useRef, useState } from "react";
import { readMeeting, type Meeting } from "@/lib/meeting-project";
import { Button, Input } from "./ui";

type Entry = { key: string; name: string; cnpj: string; total: number; at: number };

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
          setMessage("");
          setQuery("");
          try {
            refresh();
          } catch {
            setMessage("Armazenamento indisponível neste navegador.");
          }
          dialog.current?.showModal();
        }}
      >
        <History size={16} />
        Histórico
      </Button>
      <dialog
        ref={dialog}
        aria-label="Histórico de reuniões"
        className="m-auto w-[min(94vw,580px)] space-y-4 rounded-card border border-line bg-panel p-5 text-ink backdrop:bg-[var(--overlay)]"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Histórico de reuniões</h2>
          <Button variant="ghost" aria-label="Fechar histórico" onClick={() => dialog.current?.close()}>
            <X size={18} />
          </Button>
        </div>
        <p className="text-sm text-muted">
          As reuniões ficam neste navegador, neste dispositivo. Ao retomar, o simulador atualiza as tarifas e
          mantém os preços observados. Para atualizar os anúncios, refaça a busca.
        </p>
        <Button disabled={!lead} onClick={save}>
          Salvar simulação atual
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
          {!visible.length && <li className="py-3 text-sm text-muted">Nenhuma reunião encontrada.</li>}
          {visible.map((e) => (
            <li key={e.key} className="flex items-center gap-2 py-2">
              <button
                className="focus-ring flex-1 break-words text-left text-sm hover:text-green-text"
                disabled={!e.total}
                onClick={() => {
                  try {
                    const saved = readMeeting(localStorage.getItem(e.key) || "");
                    if (resume(saved)) dialog.current?.close();
                  } catch {
                    setMessage("Não foi possível abrir este registro.");
                  }
                }}
              >
                <b>{e.name}</b>
                <span className="block text-xs text-muted">
                  {new Date(e.at).toLocaleString("pt-BR")} · {e.total}{" "}
                  {e.total === 1 ? "produto" : "produtos"}
                </span>
              </button>
              <Button
                variant="ghost"
                aria-label={"Excluir reunião de " + e.name}
                onClick={() => {
                  if (!window.confirm("Excluir esta reunião de " + e.name + " do histórico local?")) return;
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
              </Button>
            </li>
          ))}
        </ul>
      </dialog>
    </>
  );
}
