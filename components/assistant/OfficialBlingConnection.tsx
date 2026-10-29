"use client";
import React, { useEffect, useRef, useState } from "react";
import { Link2, Loader2, ShieldCheck } from "lucide-react";
import styles from "./official-bling-connection.module.css";

export type OfficialBlingStatus = {
  connected: boolean;
  needsReconnect: boolean;
  connectedAt: string | null;
};
export function OfficialBlingConnection({ projectId, initialStatus }: {
  projectId: string;
  initialStatus: OfficialBlingStatus;
}) {
  const [status, setStatus] = useState(initialStatus);
  const [pendingAction, setPendingAction] = useState<"connect" | "disconnect" | null>(null);
  const pending = pendingAction !== null;
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const inFlight = useRef(false);
  const usable = status.connected && !status.needsReconnect;

  useEffect(() => {
    const url = new URL(window.location.href);
    const result = url.searchParams.get("blingMcp");
    if (!result) return;
    setNotice(result === "connected" && initialStatus.connected && !initialStatus.needsReconnect
      ? { text: "Bling conectado ao assistente.", error: false }
      : { text: "Não foi possível concluir a conexão com o Bling. Tente novamente.", error: true });
    url.searchParams.delete("blingMcp");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }, [initialStatus.connected, initialStatus.needsReconnect]);

  async function connect() {
    if (inFlight.current) return;
    inFlight.current = true;
    setPendingAction("connect");
    setNotice(null);
    try {
      const response = await fetch(`/api/assistant/bling-mcp/start?projectId=${encodeURIComponent(projectId)}`, { method: "POST" });
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (typeof data.authorizationUrl !== "string") throw new Error();
      const target = new URL(data.authorizationUrl);
      if (target.origin !== "https://mcp.bling.com.br" || target.username || target.password) throw new Error();
      window.location.assign(target.href);
      // Keep the action disabled while the browser leaves for authorization.
    } catch {
      inFlight.current = false;
      setPendingAction(null);
      setNotice({ text: "Não foi possível conectar ao Bling. Tente novamente.", error: true });
    }
  }
  async function disconnect() {
    if (inFlight.current) return;
    inFlight.current = true;
    setPendingAction("disconnect");
    setNotice(null);
    try {
      const response = await fetch(`/api/assistant/bling-mcp?projectId=${encodeURIComponent(projectId)}`, { method: "DELETE" });
      if (!response.ok) throw new Error();
      setStatus({ connected: false, needsReconnect: false, connectedAt: null });
      setNotice({ text: "Bling desconectado do assistente.", error: false });
    } catch {
      setNotice({ text: "Não foi possível desconectar o Bling do assistente. Tente novamente.", error: true });
    } finally {
      inFlight.current = false;
      setPendingAction(null);
    }
  }
  return (
    <section className={styles.connection} aria-label="Conexão Bling do assistente" aria-busy={pending}>
      <div className={styles.row}>
        <div className={styles.identity}>
          <ShieldCheck size={15} aria-hidden="true" />
          <div>
            <p className={styles.title}>{usable ? "Bling conectado ao assistente" : status.needsReconnect ? "A conexão do assistente precisa ser renovada" : "Consulte o Bling pelo assistente"}</p>
            <p className={styles.description}>Conexão oficial · O assistente só executa consultas</p>
            {!usable && <p className={styles.description}>Confira as permissões exibidas pelo Bling antes de autorizar.</p>}
          </div>
        </div>
        <div className={styles.actions}>
          {!usable && <button type="button" disabled={pending} onClick={() => void connect()}>
            {pendingAction === "connect" ? <Loader2 size={13} className={styles.spin} aria-hidden="true" /> : <Link2 size={13} aria-hidden="true" />}
            {pendingAction === "connect" ? "Abrindo Bling…" : status.needsReconnect ? "Reconectar Bling ao assistente" : "Conectar Bling ao assistente"}
          </button>}
          {(status.connected || status.needsReconnect) && <button type="button" className={styles.disconnect} disabled={pending} onClick={() => void disconnect()}>
            {pendingAction === "disconnect" ? "Desconectando…" : "Desconectar Bling do assistente"}
          </button>}
        </div>
      </div>
      {notice && <p className={`${styles.notice} ${notice.error ? styles.error : ""}`} role={notice.error ? "alert" : "status"}>{notice.text}</p>}
    </section>
  );
}
