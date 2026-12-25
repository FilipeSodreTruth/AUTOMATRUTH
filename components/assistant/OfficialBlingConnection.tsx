"use client";
import React, { useEffect, useRef, useState } from "react";
import { ChevronDown, Link2, Loader2, ShieldCheck } from "lucide-react";
import { READONLY_BLING_SCOPES } from "@/lib/assistant/bling-readonly/scopes";
import styles from "./official-bling-connection.module.css";
import { BlingSetupGuide } from "./BlingSetupGuide";

export type OfficialBlingStatus = {
  configured: boolean;
  grantedScopes: string[];
  connected: boolean;
  needsReconnect: boolean;
  connectedAt: string | null;
  redirectUri?: string;
};
export function OfficialBlingConnection({ projectId, initialStatus, compact = false }: {
  projectId: string;
  initialStatus: OfficialBlingStatus;
  compact?: boolean;
}) {
  const [status, setStatus] = useState(initialStatus);
  const [editing, setEditing] = useState(false);
  const [officialUrl, setOfficialUrl] = useState<string | null>(null);
  const configurationForm = useRef<HTMLFormElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const wrongDomain = officialUrl !== null;
  const [pendingAction, setPendingAction] = useState<"connect" | "disconnect" | "configure" | null>(null);
  const pending = pendingAction !== null;
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const inFlight = useRef(false);
  const disclosure = useRef<HTMLDetailsElement>(null);
  const usable = status.connected && !status.needsReconnect;
  const grantedAccess = [...new Set(status.grantedScopes)].flatMap(id => READONLY_BLING_SCOPES[id] ? [READONLY_BLING_SCOPES[id]] : []);

  useEffect(() => {
    try {
      const url = status.redirectUri ? new URL(status.redirectUri) : null;
      setOfficialUrl(url && ['https:', 'http:'].includes(url.protocol) && url.origin !== window.location.origin ? `${url.origin}/assistente` : null);
    } catch { setOfficialUrl(null); }
  }, [status.redirectUri]);
  useEffect(() => { if (editing) configurationForm.current?.querySelector('input')?.focus(); }, [editing]);

  useEffect(() => {
    if (!compact) return;
    function dismiss(event: PointerEvent | KeyboardEvent) {
      if (document.querySelector('dialog[data-bling-setup-guide][open]')) return;
      const panel = disclosure.current;
      if (!panel?.open) return;
      if (event instanceof KeyboardEvent) {
        if (event.key !== "Escape") return;
        panel.open = false;
        panel.querySelector("summary")?.focus();
      } else if (event.target instanceof Node && !panel.contains(event.target)) panel.open = false;
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", dismiss);
    };
  }, [compact]);
  useEffect(() => {
    if (notice && disclosure.current) disclosure.current.open = true;
  }, [notice]);

  useEffect(() => {
    const url = new URL(window.location.href);
    const result = url.searchParams.get("blingReadonly");
    if (!result) return;
    setNotice(result === "connected" && initialStatus.connected && !initialStatus.needsReconnect
      ? { text: "Bling conectado ao assistente.", error: false }
      : { text: "Não foi possível concluir a conexão com o Bling. Tente novamente.", error: true });
    url.searchParams.delete("blingReadonly");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }, [initialStatus.connected, initialStatus.needsReconnect]);

  async function configure(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || wrongDomain) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    inFlight.current = true;
    setPendingAction("configure");
    setNotice(null);
    try {
      const response = await fetch(`/api/assistant/bling-readonly?projectId=${encodeURIComponent(projectId)}`, {
        method: "PUT", headers: { "content-type": "application/json" },
        body: JSON.stringify({ clientId: String(fields.get("clientId") || '').trim(), clientSecret: String(fields.get("clientSecret") || '').trim() }),
      });
      if (!response.ok) {
        const detail = await response.json().catch(() => ({}));
        const text = response.status === 401
          ? "Sua sessão expirou. Entre novamente e abra o projeto."
          : detail.code === "ASSISTANT_ORIGIN_DENIED" || detail.error === "Origem não permitida."
          ? "O servidor não reconheceu o endereço do site. Atualize a página; se persistir, avise o administrador."
          : detail.error === "Projeto ativo indisponível."
          ? "O projeto ativo mudou. Abra este projeto novamente antes de configurar a conexão."
          : response.status === 403
          ? "Você não tem acesso para configurar a conexão neste projeto."
          : response.status === 400
          ? "Confira se o Client ID e o Client Secret foram preenchidos por completo."
          : response.status === 503
          ? "A conexão do assistente está indisponível no servidor. Avise o administrador."
          : "O servidor não conseguiu salvar o aplicativo. Tente novamente; se persistir, avise o administrador.";
        setNotice({ text, error: true });
        return;
      }
      form.reset();
      setStatus({ ...status, configured: true, connected: false, needsReconnect: false, connectedAt: null, grantedScopes: [] });
      setEditing(false);
      setNotice({ text: "Aplicativo configurado. Confira o consentimento no Bling antes de autorizar.", error: false });
    } catch {
      setNotice({ text: "Não foi possível acessar o servidor. Verifique sua conexão e tente novamente.", error: true });
    } finally {
      // Never retain the secret after a submission, including failed requests.
      const secret = form.elements.namedItem("clientSecret") as HTMLInputElement | null;
      if (secret) secret.value = "";
      inFlight.current = false;
      setPendingAction(null);
    }
  }
  async function connect() {
    if (inFlight.current || wrongDomain) return;
    inFlight.current = true;
    setPendingAction("connect");
    setNotice(null);
    try {
      const response = await fetch(`/api/assistant/bling-readonly/start?projectId=${encodeURIComponent(projectId)}`, { method: "POST" });
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (typeof data.authorizationUrl !== "string") throw new Error();
      const target = new URL(data.authorizationUrl);
      if (target.origin !== "https://www.bling.com.br" || target.pathname !== "/Api/v3/oauth/authorize" || target.username || target.password) throw new Error();
      window.location.assign(target.href);
      // Keep the action disabled while the browser leaves for authorization.
    } catch {
      inFlight.current = false;
      setPendingAction(null);
      setNotice({ text: "Não foi possível conectar ao Bling. Tente novamente.", error: true });
    }
  }
  async function disconnect() {
    if (inFlight.current || wrongDomain) return;
    inFlight.current = true;
    setPendingAction("disconnect");
    setNotice(null);
    try {
      const response = await fetch(`/api/assistant/bling-readonly?projectId=${encodeURIComponent(projectId)}`, { method: "DELETE" });
      if (!response.ok) throw new Error();
      setStatus({ ...status, connected: false, needsReconnect: false, connectedAt: null, grantedScopes: [] });
      setNotice({ text: "Bling desconectado do assistente.", error: false });
    } catch {
      setNotice({ text: "Não foi possível desconectar o Bling do assistente. Tente novamente.", error: true });
    } finally {
      inFlight.current = false;
      setPendingAction(null);
    }
  }
  const panel = (
    <section className={styles.connection} aria-label="Conexão Bling do assistente" aria-busy={pending}>
      <div className={styles.row}>
        <div className={styles.identity}>
          <ShieldCheck size={15} aria-hidden="true" />
          <div>
            <p className={styles.title}>{usable ? "Bling conectado ao assistente" : status.needsReconnect ? "A conexão do assistente precisa ser renovada" : "Consulte o Bling pelo assistente"}</p>
            <p className={styles.description}>Aplicativo próprio · O assistente só executa consultas</p>
            {!usable && <p className={styles.description}>Confira as permissões exibidas pelo Bling antes de autorizar.</p>}
          </div>
        </div>
        <div className={styles.actions}>
          {status.configured && !usable && <button type="button" disabled={pending || editing || wrongDomain} onClick={() => void connect()}>
            {pendingAction === "connect" ? <Loader2 size={13} className={styles.spin} aria-hidden="true" /> : <Link2 size={13} aria-hidden="true" />}
            {pendingAction === "connect" ? "Abrindo Bling…" : status.needsReconnect ? "Reconectar Bling ao assistente" : "Conectar Bling ao assistente"}
          </button>}
          {usable && <button type="button" disabled={pending || editing || wrongDomain} onClick={() => void connect()}>{pendingAction === 'connect' ? 'Abrindo Bling…' : 'Atualizar permissões'}</button>}
          {status.configured && <button ref={editButton} type="button" disabled={pending || editing || wrongDomain} onClick={() => { setNotice(null); setEditing(true); }}>Editar aplicativo</button>}
          {(status.connected || status.needsReconnect) && <button type="button" className={styles.disconnect} disabled={pending || editing || wrongDomain} onClick={() => void disconnect()}>
            {pendingAction === "disconnect" ? "Desconectando…" : "Desconectar Bling do assistente"}
          </button>}
        </div>
      </div>
      {usable && grantedAccess.length > 0 && <div className={styles.access}>
        <p className={styles.description}>Somente consulta · {grantedAccess.length} {grantedAccess.length === 1 ? "permissão verificada" : "permissões verificadas"}</p>
        <details>
          <summary>Ver acessos</summary>
          <ul>{grantedAccess.map(name => <li key={name}>{name}</li>)}</ul>
        </details>
      </div>}
      {officialUrl && <p className={styles.domainNotice}>Use o domínio oficial para configurar ou autorizar esta conexão. <a href={officialUrl}>Abrir assistente no domínio oficial</a></p>}
      <BlingSetupGuide redirectUri={status.redirectUri} />
      {(!status.configured || editing) && <form ref={configurationForm} className={styles.configuration} onSubmit={event => void configure(event)}>
        <p className={styles.description}>{status.configured ? 'Salvar substitui o aplicativo desta conexão. Será necessário autorizar novamente no Bling. Até salvar, a conexão atual continua disponível.' : 'Configure um aplicativo próprio do Bling apenas com as áreas de consulta disponíveis para sua conta.'}</p>
        <label>Client ID<input name="clientId" required autoComplete="off" disabled={pending} /></label>
        <label>Client secret<input name="clientSecret" type="password" required autoComplete="new-password" disabled={pending} /></label>
        <button type="submit" disabled={pending || wrongDomain}>{pendingAction === "configure" ? "Salvando…" : status.configured ? "Salvar alterações" : "Salvar aplicativo de consulta"}</button>
        {editing && <button type="button" disabled={pending} onClick={() => { setEditing(false); setNotice(null); editButton.current?.focus(); }}>Cancelar</button>}
      </form>}
      {notice && <p className={`${styles.notice} ${notice.error ? styles.error : ""}`} role={notice.error ? "alert" : "status"}>{notice.text}</p>}
    </section>
  );
  if (!compact) return panel;
  return (
    <details ref={disclosure} className={styles.compact}>
      <summary aria-label={`Conexão Bling do assistente: ${usable ? "conectado" : status.needsReconnect ? "precisa reconectar" : "desconectado"}`} title="Conexão e permissões do assistente">
        <span className={usable ? styles.connectedDot : styles.disconnectedDot} aria-hidden="true" />
        <span>{usable ? "Bling conectado" : status.needsReconnect ? "Reconectar Bling" : "Conectar Bling"}</span>
        <ChevronDown size={13} aria-hidden="true" />
      </summary>
      <div className={styles.popover}>{panel}</div>
    </details>
  );
}
