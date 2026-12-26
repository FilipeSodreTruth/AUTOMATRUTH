"use client";
import { useRef, useState } from "react";
import { Button, Input, Select } from "@/components/ui";

import { labels, metrics } from "@/lib/portal-pricing";

type Access = { pricingFields: string[]; key: string; email: string | null; expiresAt: string | null };

export function PortalShare({ id, name }: { id: string; name: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [access, setAccess] = useState<Access | null>();
  const [fields, setFields] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, notify] = useState("");
  const url = access ? location.origin + "/vitrine/" + access.key : "";
  async function request(method: string, form?: HTMLFormElement) {
    setBusy(true);
    notify("");
    try {
      const data = form && new FormData(form);
      const response = await fetch(`/api/projects/${id}/vitrine`, {
        method, cache: "no-store", headers: { "Content-Type": "application/json" },
        body: data ? JSON.stringify({ ...Object.fromEntries(data), days: Number(data.get("days")), pricingFields: fields })
          : method === "PATCH" ? JSON.stringify({ pricingFields: fields }) : undefined
      });
      if (!response.ok) throw new Error();
      const saved = await response.json();
      setAccess(saved);
      setFields(saved?.pricingFields ?? []);
      if (method === "PATCH") notify("Visibilidade salva. O link e a senha continuam iguais.");
      form?.reset();
      if (method === "PUT") notify("Acesso salvo. Envie a senha separadamente.");
      if (method === "DELETE") notify("Acesso revogado. O link anterior foi desativado.");
    } catch { notify("Não foi possível concluir. Confira os dados e tente novamente."); }
    finally { setBusy(false); }
  }

  return <>
    <Button variant="ghost" onClick={() => {
      setAccess(undefined);
      dialog.current?.showModal();
      void request("GET");
    }}>Compartilhar vitrine</Button>
    <dialog ref={dialog} aria-label="Compartilhar vitrine" onClose={() => setAccess(undefined)}
      className="m-auto max-h-[90dvh] overflow-auto w-[94vw] max-w-md rounded-2xl bg-[var(--panel)] p-6 text-[var(--ink)] backdrop:bg-black/70">
      <header className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">{name}</h2>
        <Button variant="ghost" onClick={() => dialog.current?.close()}>Fechar</Button>
      </header>
      <p className="my-4 text-sm text-[var(--muted)]">Somente leitura de todos os produtos deste projeto, incluindo fotos em revisão.</p>
      {access && <div className="mb-5 grid gap-2">
        <strong>{access.expiresAt ? (Date.parse(access.expiresAt) <= Date.now() ? "Expirado" : "Válido até " + new Date(access.expiresAt).toLocaleString("pt-BR")) : "Sem vencimento"}</strong>
        <Input aria-label="Link da vitrine" readOnly value={url} onFocus={e => e.target.select()}/>
        {["localhost", "127.0.0.1"].includes(location.hostname) && <small>Link local. Não envie ao cliente.</small>}
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={async () => {
            try { await navigator.clipboard.writeText(url); notify("Link copiado."); }
            catch { notify("Selecione o link e copie manualmente."); }
          }}>Copiar link</Button>
          <Button disabled={busy} variant="danger" onClick={() => {
            if (confirm("Desativar o link e revogar o acesso à vitrine?")) void request("DELETE");
          }}>Revogar acesso</Button>
        </div>
      </div>}
      {access !== undefined && <fieldset disabled={busy} className="mb-4 grid gap-2 rounded-xl border border-[var(--line)] p-3 text-sm">
        <legend>Precificação na vitrine</legend>
        <label><input type="checkbox" checked={fields.includes("price")}
          onChange={e => setFields(e.target.checked ? ["price"] : [])}/> Mostrar preço e plataforma</label>
        {fields.includes("price") && <>
          <p className="text-xs text-[var(--muted)]">Selecione os dados que o cliente poderá consultar. Lucro e valor a receber juntos permitem calcular o custo.</p>
          {[...metrics, "price_review" as const, "simulations" as const].map(key => <label key={key}>
            <input type="checkbox" checked={fields.includes(key)}
              onChange={e => setFields(e.target.checked ? [...fields,key] : fields.filter(k => k !== key))}/>
            {" "}{key === "price_review" ? "Permitir ao cliente aprovar preços ou pedir ajustes" : key === "simulations" ? "Incluir preços simulados" : labels[key]}
          </label>)}
        </>}
        {access && <Button variant="secondary" onClick={() => void request("PATCH")}>Salvar visibilidade</Button>}
      </fieldset>}
      {access !== undefined && <form key={JSON.stringify(access)} className="grid gap-4 text-sm" onSubmit={e => {
        e.preventDefault();
        void request("PUT", e.currentTarget);
      }}>
        <label>E-mail opcional<Input type="email" name="email" defaultValue={access?.email || ""} placeholder="Em branco para pedir só a senha"/></label>
        <label>{access ? "Nova senha" : "Senha"} (mínimo de 12 caracteres)
          <Input name="password" type="password" required minLength={12} maxLength={128} autoComplete="new-password"/>
        </label>
        <label>Validade a partir de hoje<Select name="days" defaultValue={access && !access.expiresAt ? "0" : "30"}>
          <option value="30">30 dias</option><option value="0">Sem vencimento</option>
        </Select></label>
        <Button disabled={busy} type="submit">{access ? "Alterar senha e renovar" : "Criar acesso"}</Button>
      </form>}
      <p className="mt-3 text-sm" role="status">{busy ? "Aguarde…" : message}</p>
    </dialog>
  </>;
}
