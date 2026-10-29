"use client";
import React, { useEffect, useRef, useState } from "react";
import {
  mapAssistantSheet,
  type SheetPreview,
} from "@/lib/assistant/sheet-mapping";
import type {
  ComparisonInput,
  ComparisonResult,
} from "@/lib/assistant/comparison";
import { assistantApi, assistantUrl } from "./client";
import {FileSpreadsheet,Upload,ArrowRight,Play,Pause,Download,Trash2,CheckCircle2,AlertCircle,ChevronDown,ShieldCheck,Loader2} from "lucide-react";
import styles from "./comparison.module.css";
export type AssistantComparisonView = {
  id: string;
  state: string;
  inputs: ComparisonInput[];
  results: ComparisonResult[];
  createdAt: string;
};
type Props = {
  projectId: string;
  conversationId: string;
  comparisons: AssistantComparisonView[];
  initialFile?: File|null;
  onFileConsumed?:()=>void;
};
export function ComparisonPanel({
  projectId,
  conversationId,
  comparisons,initialFile,onFileConsumed,
}: Props) {
  const [runs, setRuns] = useState(comparisons),
    [selected, setSelected] = useState(comparisons[0]?.id ?? ""),
    [preview, setPreview] = useState<SheetPreview | null>(null),
    [sheetIndex, setSheetIndex] = useState(0),
    [mapping, setMapping] = useState<{
      sku?: number;
      gtin?: number;
      name?: number;
    }>({}),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const fileInput=useRef<HTMLInputElement>(null),consumedFiles=useRef(new WeakSet<File>());
  const [fileName,setFileName]=useState(""),[dragging,setDragging]=useState(false);
  const operation = useRef<{
      controller: AbortController;
      generation: number;
    } | null>(null),
    generation = useRef(0);
  const stop = () => {
    generation.current++;
    operation.current?.controller.abort();
    operation.current = null;
    setBusy(false);
  };
  useEffect(() => {
    setRuns(comparisons);
    setSelected(comparisons[0]?.id ?? "");
    setPreview(null);
    setError("");
    setBusy(false);
    return () => {
      generation.current++;
      operation.current?.controller.abort();
      operation.current = null;
    };
  }, [projectId, conversationId]); // A scope switch discards all prior in-flight work.
  useEffect(() => {
    setRuns((old) => [
      ...comparisons,
      ...old.filter((run) => !comparisons.some((value) => value.id === run.id)),
    ]);
  }, [comparisons]);
  useEffect(()=>{let cancelled=false;if(initialFile&&!busy&&!consumedFiles.current.has(initialFile)){queueMicrotask(()=>{if(cancelled||operation.current)return;consumedFiles.current.add(initialFile);void upload(initialFile);onFileConsumed?.();});}return()=>{cancelled=true;};},[initialFile,busy,projectId,conversationId]);
  const active = runs.find((run) => run.id === selected),
    sheet = preview?.sheets[sheetIndex];
  function begin() {
    if (operation.current) return null;
    const current = {
      controller: new AbortController(),
      generation: ++generation.current,
    };
    operation.current = current;
    setBusy(true);
    setError("");
    return current;
  }
  function current(op: NonNullable<typeof operation.current>) {
    return (
      generation.current === op.generation && !op.controller.signal.aborted
    );
  }
  function finish(op: NonNullable<typeof operation.current>) {
    if (current(op)) {
      operation.current = null;
      setBusy(false);
    }
  }
  function failure(op: NonNullable<typeof operation.current>, reason: unknown) {
    if (current(op))
      setError(
        reason instanceof Error ? reason.message : "Não foi possível concluir.",
      );
  }
  function remember(run: AssistantComparisonView) {
    setRuns((old) => [run, ...old.filter((value) => value.id !== run.id)]);
    setSelected(run.id);
  }
  async function upload(file: File) {
    const op = begin();
    if (!op) return;
    try {
      if (file.size > 5 * 1024 * 1024)
        throw Error("Arquivo acima do limite de 5 MB.");
      const body = new FormData();
      body.set("file", file);
      const value = await assistantApi<SheetPreview>(
        projectId,
        "/spreadsheet",
        { method: "POST", body, signal: op.controller.signal },
      );
      if (current(op)) {
        setFileName(file.name);
        setPreview(value);
        setSheetIndex(0);
        setMapping({});
      }
    } catch (reason) {
      failure(op, reason);
    } finally {
      finish(op);
    }
  }
  async function create() {
    const op = begin();
    if (!op || !sheet) return;
    try {
      const rows = mapAssistantSheet(sheet, mapping);
      const value = await assistantApi<{ comparison: AssistantComparisonView }>(
        projectId,
        `/conversations/${encodeURIComponent(conversationId)}/comparisons`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rows, requestId: crypto.randomUUID() }),
          signal: op.controller.signal,
        },
      );
      if (current(op)) {
        remember(value.comparison);
        setPreview(null);
      }
    } catch (reason) {
      failure(op, reason);
    } finally {
      finish(op);
    }
  }
  async function resume() {
    const op = begin();
    if (!op || !active) return;
    try {
      let run = active;
      while (current(op) && run.state === "pending") {
        const value = await assistantApi<{
          comparison: AssistantComparisonView;
        }>(projectId, `/comparisons/${encodeURIComponent(run.id)}/step`, {
          method: "POST",
          signal: op.controller.signal,
        });
        if (!current(op)) break;
        run = value.comparison;
        remember(run);
      }
    } catch (reason) {
      failure(op, reason);
    } finally {
      finish(op);
    }
  }
  async function cancel() {
    const op = begin();
    if (!op || !active) return;
    try {
      await assistantApi(
        projectId,
        `/comparisons/${encodeURIComponent(active.id)}`,
        { method: "DELETE", signal: op.controller.signal },
      );
      if (current(op)) {
        setRuns((old) => old.filter((run) => run.id !== active.id));
        setSelected("");
      }
    } catch (reason) {
      failure(op, reason);
    } finally {
      finish(op);
    }
  }
  const totals =
    active?.results.reduce<Record<string, number>>(
      (counts, row) => ({
        ...counts,
        [row.status]: (counts[row.status] ?? 0) + 1,
      }),
      {},
    ) ?? {};
  const labels:Record<string,string>={encontrado:'Encontrado',ausente:'Ausente',ambiguo:'Ambíguo',conflito:'Conflito',identificador_invalido:'Revisar código',nao_verificado:'Não verificado'};
  const date=(value:string)=>{const parsed=new Date(value);return Number.isNaN(parsed.getTime())?'Conferência salva':parsed.toLocaleDateString('pt-BR',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'});};
  const percent=active?.inputs.length?Math.round(active.results.length/active.inputs.length*100):0;
  return <section className={styles.panel} aria-label="Conferência de planilha">
    <div className={styles.intro}><span className={styles.eyebrow}>CONFERÊNCIA DE CATÁLOGO</span><h2>Da planilha ao resultado.</h2><p>Descubra quais produtos já estão na sua conta Bling, sem alterar o catálogo.</p></div>
    <input ref={fileInput} className={styles.hidden} aria-label="Enviar planilha" type="file" accept=".csv,.xlsx" disabled={busy} onChange={event=>{const file=event.target.files?.[0];if(file)void upload(file);event.target.value='';}}/>
    <button className={`${styles.dropzone} ${dragging?styles.dragging:''}`} disabled={busy} onClick={()=>fileInput.current?.click()} onDragOver={event=>{event.preventDefault();setDragging(true);}} onDragLeave={()=>setDragging(false)} onDrop={event=>{event.preventDefault();setDragging(false);const file=event.dataTransfer.files[0];if(file&&!busy)void upload(file);}}>
      <span className={styles.uploadIcon}>{busy&&!active?<Loader2 size={24} className={styles.spin}/>:<Upload size={23}/>}</span><strong>{busy&&!active?'Preparando sua planilha…':'Solte sua planilha aqui'}</strong><span>ou clique para escolher um arquivo</span><small>CSV ou XLSX · até 5 MB · 2.000 linhas</small>
    </button>
    {error&&<div role="alert" className={styles.error}><AlertCircle size={16}/><span>{error}</span></div>}
    {sheet&&<div className={styles.mappingCard}>
      <div className={styles.fileCard}><span className={styles.fileIcon}><FileSpreadsheet size={22}/></span><div><strong>{fileName||'Planilha anexada'}</strong><span>{sheet.rows.length.toLocaleString('pt-BR')} linhas · {sheet.headers.length} colunas</span></div><CheckCircle2 size={17} className={styles.green}/></div>
      <div className={styles.stepTitle}><span>01</span><div><h3>Identifique as colunas</h3><p>Selecione SKU ou GTIN para uma comparação exata.</p></div></div>
      {(preview?.sheets.length??0)>1&&<label className={styles.field}>Aba da planilha<div className={styles.selectWrap}><select aria-label="Aba" disabled={busy} value={sheetIndex} onChange={event=>{setSheetIndex(Number(event.target.value));setMapping({});}}>{preview?.sheets.map((value,index)=><option key={index} value={index}>{value.name}</option>)}</select><ChevronDown size={14}/></div></label>}
      <div className={styles.mappingGrid}>{(['sku','gtin','name'] as const).map(key=><label key={key} className={styles.field}>{key==='name'?'Nome':key.toUpperCase()}<div className={styles.selectWrap}><select aria-label={`Coluna ${key}`} disabled={busy} value={mapping[key]??''} onChange={event=>setMapping(old=>({...old,[key]:event.target.value===''?undefined:Number(event.target.value)}))}><option value="">Selecionar</option>{sheet.headers.map((header,index)=><option key={index} value={index}>{header||`Coluna ${index+1}`}</option>)}</select><ChevronDown size={14}/></div></label>)}</div>
      <p className={styles.hint}>Preserve os zeros à esquerda. Códigos numéricos do XLSX precisam estar em formato de texto.</p>
      <div className={styles.sampleHeader}><span>PRÉVIA DO ARQUIVO</span><span>Primeiras 5 linhas</span></div>
      <div className={styles.tableScroll}><table className={styles.sample}><thead><tr>{sheet.headers.map((header,index)=><th key={index}>{header}</th>)}</tr></thead><tbody>{sheet.rows.slice(0,5).map((row,index)=><tr key={index}>{row.map((cell,column)=><td key={column}>{cell||'—'}</td>)}</tr>)}</tbody></table></div>
      <button className={styles.primary} disabled={busy||(mapping.sku===undefined&&mapping.gtin===undefined)} onClick={()=>void create()}>{busy?<Loader2 size={16} className={styles.spin}/>:<ArrowRight size={16}/>}Criar conferência</button>
    </div>}
    {runs.length>0&&<div className={styles.history}><label className={styles.field}>Conferências anteriores<div className={styles.selectWrap}><select aria-label="Conferência" value={selected} onChange={event=>{stop();setSelected(event.target.value);setError('');}}><option value="">Selecionar conferência</option>{runs.map((run,index)=><option key={run.id} value={run.id}>{date(run.createdAt)} · {run.results.length}/{run.inputs.length} linhas</option>)}</select><ChevronDown size={14}/></div></label></div>}
    {active&&<div className={styles.results}>
      <div className={styles.resultHeading}><div><span className={styles.eyebrow}>RESULTADO DA CONFERÊNCIA</span><h3>{active.state==='complete'?'Tudo conferido.':busy?'Conferindo produtos…':'Continue de onde parou.'}</h3></div>{active.state==='complete'&&<CheckCircle2 size={24} className={styles.green}/>}</div>
      <div className={styles.progressMeta}><span>{active.results.length} de {active.inputs.length} linhas verificadas</span><strong>{percent}%</strong></div><div className={styles.progress}><span style={{width:`${percent}%`}}/></div>
      <div className={styles.counts}><div><span className={styles.countGreen}>{totals.encontrado??0}</span><small>Encontrados</small></div><div><span>{totals.ausente??0}</span><small>Ausentes</small></div><div><span className={styles.countAmber}>{active.results.length-(totals.encontrado??0)-(totals.ausente??0)}</span><small>Para revisar</small></div></div>
      <div className={styles.actions}>{active.state==='pending'&&!busy&&<button className={styles.primary} onClick={()=>void resume()}><Play size={15}/>Retomar conferência</button>}{busy&&<button className={styles.secondary} onClick={stop}><Pause size={15}/>Pausar</button>}<a className={active.state==='complete'?styles.primary:styles.secondary} href={assistantUrl(projectId,`/comparisons/${encodeURIComponent(active.id)}/export`)}><Download size={15}/>Baixar CSV</a><button className={styles.iconButton} disabled={busy} onClick={()=>void cancel()} aria-label="Cancelar conferência" title="Cancelar conferência"><Trash2 size={16}/></button></div>
      {active.results.length>0&&<div className={styles.tableScroll}><table className={styles.resultTable}><thead><tr><th>Linha</th><th>Produto / código</th><th>Situação</th><th>Detalhes</th></tr></thead><tbody>{active.results.map((row,index)=><tr key={index}><td className={styles.rowNumber}>{row.row}</td><td><strong>{row.name||row.sku||row.gtin||'Sem identificador'}</strong><span className={styles.code}>{row.sku||row.gtin||'—'}</span>{row.duplicate&&<small className={styles.duplicate}>Duplicado</small>}</td><td><span className={`${styles.badge} ${styles[row.status]||''}`}>{labels[row.status]??'Em análise'}</span></td><td className={styles.details}><span>{row.reason}</span>{row.matches.length>0&&<span>{row.matches.map(product=>product.sku??product.gtin??'Correspondência no Bling').join(', ')}</span>}<small>{date(row.checkedAt)}</small></td></tr>)}</tbody></table></div>}
      {active.state==='pending'&&!busy&&<p className={styles.hint}>Você pode fechar este painel. O progresso fica salvo para retomar depois.</p>}
    </div>}
    <div className={styles.safety}><ShieldCheck size={15}/><span>Somente consulta. Seus produtos permanecem como estão.</span></div>
  </section>;
}
export default ComparisonPanel;
