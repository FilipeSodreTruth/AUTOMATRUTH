"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BookOpen, Copy, X } from "lucide-react";
import { READONLY_BLING_SCOPES } from "@/lib/assistant/bling-readonly/scopes";
import styles from "./official-bling-connection.module.css";

export function BlingSetupGuide({ redirectUri }: { redirectUri?: string }) {
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  const [callback, setCallback] = useState("");
  const [copyNotice, setCopyNotice] = useState("");
  useEffect(() => {
    setCallback(redirectUri || `${window.location.origin}/api/assistant/bling-readonly/callback`);
  }, [redirectUri]);
  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current!;
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.showModal();
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [open]);

  async function copyCallback() {
    try {
      await navigator.clipboard.writeText(callback);
      setCopyNotice("URL de retorno copiada.");
    } catch {
      setCopyNotice("Não foi possível copiar. Selecione a URL e copie manualmente.");
    }
  }

  return (
    <div className={styles.guide}>
      <button type="button" className={styles.guideTrigger} onClick={() => { setCopyNotice(""); setOpen(true); }} aria-haspopup="dialog"><BookOpen size={15} aria-hidden="true" /> Como criar o aplicativo do assistente</button>
      {open && createPortal(
        <dialog ref={dialogRef} data-bling-setup-guide aria-labelledby={headingId} className={styles.guideDialog}
          onCancel={event => { event.preventDefault(); setOpen(false); }}
          onClose={() => setOpen(false)}
          onClick={event => { if (event.target === event.currentTarget) setOpen(false); }}>
        <div className={styles.guideFrame}>
          <header className={styles.guideHeader}>
            <div><p>CONEXÃO BLING</p><h2 id={headingId}>Configure o aplicativo do assistente</h2></div>
            <button type="button" aria-label="Fechar guia" onClick={() => setOpen(false)}><X size={20} aria-hidden="true" /></button>
          </header>
      <div className={`${styles.guideContent} ${styles.guideBody}`}>
        <p>Este projeto usa duas conexões independentes com a mesma conta Bling:</p>
        <dl className={styles.appComparison}>
          <div><dt>AutomaTruth — Cadastro</dt><dd>Usado nas telas de cadastro e envio de produtos. Tem as permissões de consulta e gravação necessárias a essas operações.</dd></div>
          <div><dt>AutomaTruth — Assistente</dt><dd>Usado pelo chat. Autorize somente consulta. Crie outro aplicativo: as credenciais do app de cadastro não devem ser usadas aqui.</dd></div>
        </dl>
        <ol className={styles.setupSteps}>
          <li>
            <strong>Crie um aplicativo próprio no Bling.</strong>
            <p>Entre na conta que deseja conectar, com um usuário autorizado a cadastrar aplicativos. Acesse <strong>Central de Extensões → Área do Integrador → Criar aplicativo</strong>. Escolha uso privado e o nome <strong>AutomaTruth — Assistente</strong>. Preencha os dados de identificação solicitados.</p>
            <a href="https://developer.bling.com.br/aplicativos" target="_blank" rel="noreferrer">Ver o passo a passo oficial do Bling (nova aba)</a>
          </li>
          <li>
            <strong>Informe a URL de redirecionamento.</strong>
            <p>Copie a URL abaixo para o campo de redirecionamento do aplicativo no Bling. Use o endereço do ambiente em que a equipe vai trabalhar.</p>
            <div className={styles.callbackField}>
              <input aria-label="URL de retorno do assistente" value={callback} readOnly onFocus={event => event.currentTarget.select()} />
              <button type="button" aria-label="Copiar URL de retorno" disabled={!callback} onClick={() => void copyCallback()}><Copy size={14} aria-hidden="true" /> Copiar URL</button>
            </div>
            {copyNotice && <p role="status">{copyNotice}</p>}
          </li>
          <li>
            <strong>Escolha as áreas de consulta disponíveis para esta conta.</strong>
            <p>Na lista de escopos, pesquise os nomes abaixo. Confira a descrição de cada permissão: ela deve permitir somente visualizar/consultar. Os códigos ajudam a identificar a opção correta.</p>
            <ul className={styles.scopeList}>{Object.entries(READONLY_BLING_SCOPES).map(([id, name]) => <li key={id}><span>{name}</span> <code>{id}</code></li>)}</ul>
            <p>Não é obrigatório adicionar todas as permissões. Se o plano ou o usuário não permitir uma área, deixe-a desmarcada e autorize as demais. O assistente consulta apenas as áreas concedidas; uma área não autorizada fica indisponível.</p>
            <p className={styles.permissionWarning}><strong>Não marque:</strong> inclusão, edição, exclusão, gerenciamento, baixa de contas, inserção ou ajuste de estoque. Não selecione todas as permissões de um módulo. Se uma opção combinar consulta e alteração, deixe-a desmarcada.</p>
            <p>O assistente recusa autorizações com escopos fora desta lista. O cadastro de depósitos não está disponível nesta conexão; consultar saldos por depósito não significa acesso ao cadastro dos depósitos.</p>
          </li>
          <li>
            <strong>Salve o aplicativo e conecte a conta.</strong>
            <p>Copie o <strong>Client ID</strong> e o <strong>Client Secret</strong> do aplicativo para os campos desta conexão. Salve e clique em <strong>Conectar Bling ao assistente</strong>. Confira a conta e cada acesso exibido pelo Bling antes de autorizar. Se houver escrita ou exclusão, cancele e corrija os escopos.</p>
            <p>O Client Secret deve ser informado somente no formulário, nunca no chat. A conexão é compartilhada com os operadores deste projeto; cada projeto precisa autorizar sua conta.</p>
          </li>
        </ol>
        <p>Para mudar os acessos, edite os escopos do aplicativo no Bling e depois clique em <strong>Atualizar permissões</strong> nesta conexão. Não precisa recriar o aplicativo. Para usar outro Client ID/Secret, clique em <strong>Editar aplicativo</strong>. Mantenha o aplicativo de cadastro separado.</p>
      </div>
        <footer className={styles.guideFooter}><span>Somente consulta · conexão separada do cadastro</span><button type="button" onClick={() => setOpen(false)}>Entendi, voltar à conexão</button></footer>
        </div>
        </dialog>, document.body)}
    </div>
  );
}
