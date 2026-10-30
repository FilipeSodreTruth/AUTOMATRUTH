"use client";
import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  ArrowUp,
  FileSpreadsheet,
  History,
  Loader2,
  MessageSquare,
  Paperclip,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { OfficialBlingConnection, type OfficialBlingStatus } from "./OfficialBlingConnection";
import { NavReopenButton } from "@/components/AppShell";
import { ComparisonPanel } from "./ComparisonPanel";
import { ChatMessage } from "./AssistantMessageContent";
import { useProjectAssistant } from "./useProjectAssistant";
import styles from "./assistant.module.css";
type Props = {
  projectId: string;
  projectName: string;
  accountName: string | null;
  connected: boolean;
  modelName?: string;
  officialBlingStatus?: OfficialBlingStatus;
};
export function ProjectAssistant({
  projectId,
  projectName,
  accountName,
  connected,
  modelName = "IA do projeto",
  officialBlingStatus = { configured: false, grantedScopes: [], connected: false, needsReconnect: false, connectedAt: null },
}: Props) {
  const chat = useProjectAssistant(projectId);
  const [historyOpen, setHistoryOpen] = useState(false),
    [attachmentsOpen, setAttachmentsOpen] = useState(false),
    [initialFile, setInitialFile] = useState<File | null>(null),
    [attaching, setAttaching] = useState(false);
  const editor = useRef<HTMLTextAreaElement>(null),
    fileInput = useRef<HTMLInputElement>(null),
    bottom = useRef<HTMLDivElement>(null);
  const hasMessages = chat.messages.length > 0 || !!chat.pending || !!chat.failed;
  useEffect(() => {
    bottom.current?.scrollIntoView?.({ behavior: "smooth", block: "end" });
  }, [chat.messages.length, chat.pending, chat.failed]);
  useEffect(() => {
    if (editor.current) {
      editor.current.style.height = "auto";
      editor.current.style.height =
        Math.min(160, Math.max(28, editor.current.scrollHeight)) + "px";
    }
  }, [chat.draft]);
  useEffect(() => {
    function dismiss(event: KeyboardEvent) {
      if (event.key === "Escape" && (historyOpen || attachmentsOpen)) {
        setHistoryOpen(false);
        setAttachmentsOpen(false);
        editor.current?.focus();
      }
    }
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [historyOpen, attachmentsOpen]);
  function newChat() {
    chat.startNew();
    setHistoryOpen(false);
    setAttachmentsOpen(false);
    setInitialFile(null);
    editor.current?.focus();
  }
  function suggest(question: string) {
    chat.setDraft(question);
    editor.current?.focus();
  }
  async function openSheets(file?: File) {
    if (chat.busy || attaching) return;
    setAttaching(true);
    try {
      await chat.ensureConversation();
      if (file) setInitialFile(file);
      setAttachmentsOpen(true);
    } catch (error) {
      chat.setError(
        error instanceof Error
          ? error.message
          : "Não foi possível anexar a planilha.",
      );
    } finally {
      setAttaching(false);
    }
  }
  function submit(event: React.FormEvent) {
    event.preventDefault();
    void chat.send();
  }
  return (
    <div className={styles.workspace}>
      <header className={styles.header}>
        <div className={styles.headerIdentity}>
          <NavReopenButton className={styles.navReopen} />
          <button
            type="button"
            className={styles.iconButton}
            aria-label={historyOpen ? "Fechar histórico" : "Abrir histórico"}
            title="Histórico de conversas"
            aria-expanded={historyOpen}
            onClick={() => setHistoryOpen(!historyOpen)}
            disabled={chat.busy}
          ><History size={18} /></button>
          <div>
            <h1>Assistente</h1>
            <div className={styles.projectContext}>
              <span>{projectName}</span>
              {accountName && (
                <span className={styles.srOnly}>{accountName}</span>
              )}
            </div>
          </div>
        </div>
        <div className={styles.headerActions}>
          <OfficialBlingConnection key={projectId} projectId={projectId} initialStatus={officialBlingStatus} compact />
          <button
            type="button"
            className={styles.newButton}
            aria-label="Nova conversa"
            onClick={newChat}
            disabled={chat.busy || attaching}
          >
            <Plus size={18} />
            <span>Nova conversa</span>
          </button>
        </div>
      </header>
      <div className={styles.body}>
        {historyOpen && (
          <>
            <button
              className={styles.historyBackdrop}
              aria-label="Fechar histórico"
              onClick={() => setHistoryOpen(false)}
            />
            <aside className={styles.history}>
              <div className={styles.historyHeading}>
                <span>Suas conversas</span>
                <button
                  className={styles.iconButton}
                  aria-label="Fechar histórico"
                  onClick={() => setHistoryOpen(false)}
                >
                  <X size={16} />
                </button>
              </div>
              <button className={styles.historyNew} onClick={newChat}>
                <Plus size={15} />
                Nova conversa
              </button>
              <p className={styles.historyCaption}>Neste projeto</p>
              {!chat.conversations.length && (
                <p className={styles.historyEmpty}>
                  Suas conversas vão aparecer aqui.
                </p>
              )}
              <div className={styles.historyList}>
                {chat.conversations.map((conversation) => (
                  <button
                    key={conversation.id}
                    aria-pressed={chat.selected === conversation.id}
                    className={styles.historyItem}
                    onClick={() => {
                      void chat.load(conversation.id);
                      setHistoryOpen(false);
                      setAttachmentsOpen(false);
                    }}
                    disabled={chat.busy}
                  >
                    <MessageSquare size={14} />
                    <span>{conversation.title || "Nova conversa"}</span>
                  </button>
                ))}
              </div>
              {chat.selected && (
                <button
                  className={styles.deleteConversation}
                  onClick={() => void chat.remove()}
                  disabled={chat.busy}
                >
                  <Trash2 size={14} />
                  Excluir conversa atual
                </button>
              )}
            </aside>
          </>
        )}
        <section
          aria-label="Conversa com o assistente"
          className={`${styles.chat} ${hasMessages ? styles.chatActive : styles.chatEmpty}`}
        >
          <div className={styles.scrollArea}>
            {!hasMessages && !chat.loading && (
              <div className={styles.welcome}>
                <p className={styles.eyebrow}>{projectName}</p>
                <h2>O que vamos conferir?</h2>
                <p className={styles.welcomeDescription}>
                  Pergunte sobre produtos, vendas ou envie uma planilha.
                </p>
              </div>
            )}
            {chat.loading && (
              <div className={styles.loading}>
                <Loader2 size={18} className={styles.spin} />
                Carregando conversa…
              </div>
            )}
            {hasMessages && (
              <div className={styles.thread} aria-live="polite">
                {chat.messages.map((message) => (
                  <ChatMessage key={message.id} message={message} />
                ))}
                {chat.failed && (
                  <div className={styles.failedMessage}>
                    <article className={styles.userMessage}><p>{chat.failed}</p></article>
                    <button type="button" onClick={() => void chat.retrySend()} disabled={chat.busy}>
                      <AlertCircle size={13} aria-hidden="true" /> Resposta não concluída · Tentar novamente
                    </button>
                  </div>
                )}
                {chat.pending && (
                  <>
                    <article className={styles.userMessage}>
                      <p>{chat.pending}</p>
                    </article>
                    <div className={styles.thinking} role="status">
                      <div className={styles.messageAvatar}>
                        <Sparkles size={15} />
                      </div>
                      <span>Conferindo suas informações</span>
                      <span className={styles.thinkingDots}>
                        <i />
                        <i />
                        <i />
                      </span>
                    </div>
                  </>
                )}
                <div ref={bottom} />
              </div>
            )}
          </div>
          <div className={styles.composerArea}>
            {chat.error && (
              <div className={styles.error} role="alert">
                <AlertCircle size={15} />
                <span>{chat.error}</span>
                <button
                  className={styles.iconButton}
                  aria-label="Dispensar aviso"
                  onClick={() => chat.setError("")}
                >
                  <X size={14} />
                </button>
              </div>
            )}
            <form
              className={styles.composer}
              onSubmit={submit}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                const file = event.dataTransfer.files?.[0];
                if (file) void openSheets(file);
              }}
            >
              <label className={styles.srOnly} htmlFor="assistant-question">
                Pergunta sobre este projeto
              </label>
              <textarea
                ref={editor}
                id="assistant-question"
                aria-label="Pergunta sobre este projeto"
                placeholder={chat.busy ? "Você pode preparar a próxima pergunta…" : "Pergunte sobre o projeto…"}
                rows={1}
                maxLength={4000}
                value={chat.draft}
                disabled={chat.loading || attaching}
                onChange={(event) => chat.setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (
                    event.key === "Enter" &&
                    !event.shiftKey &&
                    !event.nativeEvent.isComposing
                  ) {
                    event.preventDefault();
                    void chat.send();
                  }
                }}
              />
              <div className={styles.composerToolbar}>
                <div className={styles.composerTools}>
                  <button
                    type="button"
                    className={styles.attachButton}
                    aria-label="Anexar planilha"
                    title="Anexar planilha CSV ou XLSX"
                    disabled={chat.busy || attaching || chat.loading}
                    onClick={() => fileInput.current?.click()}
                  >
                    <Paperclip size={18} />
                  </button>
                  <span className={styles.model}>
                    {modelName}
                  </span>
                </div>
                <button
                  type="submit"
                  className={styles.sendButton}
                  aria-label="Enviar pergunta"
                  title="Enviar pergunta"
                  disabled={
                    chat.busy || chat.loading || !chat.draft.trim() || attaching
                  }
                >
                  {chat.busy ? (
                    <Loader2 size={18} className={styles.spin} />
                  ) : (
                    <ArrowUp size={20} />
                  )}
                </button>
              </div>
            </form>
            {!hasMessages && !chat.loading && (
              <div className={styles.suggestions}>
                <button onClick={() => suggest("Confira se o SKU ")}>
                  <Search size={14} />
                  Encontrar um produto
                  <ArrowRight size={12} />
                </button>
                <button onClick={() => void openSheets()} disabled={attaching}>
                  <FileSpreadsheet size={14} />
                  Conferir uma planilha
                  <ArrowRight size={12} />
                </button>
                <button
                  onClick={() =>
                    suggest("Me ajude a entender o erro do produto ")
                  }
                >
                  <AlertCircle size={14} />
                  Entender um erro
                  <ArrowRight size={12} />
                </button>
              </div>
            )}
            <div className={styles.composerFooter}>
              <span className={styles.keyboardHint}>Enter para enviar <span aria-hidden="true">·</span> Shift + Enter para nova linha</span>
              {hasMessages && (
                <button
                  className={styles.sheetShortcut}
                  onClick={() => void openSheets()}
                  disabled={attaching || chat.busy}
                >
                  <FileSpreadsheet size={12} />
                  Planilhas
                  {chat.comparisons.length > 0 && (
                    <span>{chat.comparisons.length}</span>
                  )}
                </button>
              )}
            </div>
          </div>
        </section>
        <input
          ref={fileInput}
          type="file"
          tabIndex={-1}
          className={styles.srOnly}
          accept=".csv,.xlsx"
          aria-label="Anexo de planilha"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void openSheets(file);
            event.target.value = "";
          }}
        />
        {chat.selected && (
          <>
            <button
              className={`${styles.drawerBackdrop} ${attachmentsOpen ? styles.visible : ""}`}
              aria-label="Fechar planilhas"
              onClick={() => setAttachmentsOpen(false)}
              tabIndex={attachmentsOpen ? 0 : -1}
            />
            <aside
              className={`${styles.sheetDrawer} ${attachmentsOpen ? styles.drawerOpen : ""}`}
              aria-label="Painel de planilhas"
              aria-hidden={!attachmentsOpen}
              inert={!attachmentsOpen}
            >
              <div className={styles.drawerHeader}>
                <div>
                  <div className={styles.drawerKicker}>
                    <FileSpreadsheet size={16} />
                    CONFERÊNCIA
                  </div>
                  <h2>Suas planilhas</h2>
                  <p>Uma visão clara do que está no Bling.</p>
                </div>
                <button
                  className={styles.iconButton}
                  aria-label="Fechar planilhas"
                  onClick={() => setAttachmentsOpen(false)}
                >
                  <X size={19} />
                </button>
              </div>
              <div className={styles.drawerBody}>
                <ComparisonPanel
                  key={chat.selected}
                  projectId={projectId}
                  conversationId={chat.selected}
                  comparisons={chat.comparisons}
                  initialFile={initialFile}
                  onFileConsumed={() => setInitialFile(null)}
                />
              </div>
            </aside>
          </>
        )}
      </div>
    </div>
  );
}
