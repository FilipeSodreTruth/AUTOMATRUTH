"use client";

import { useState } from "react";
import { AlertCircle, Loader2, Sparkles, Upload } from "lucide-react";
import { Button, Textarea } from "@/components/ui";
import { AI_SPREADSHEET_MAX_CHARS, type AiSpreadsheetPreview } from "@/lib/ai-spreadsheet-contract";

export function AiSpreadsheetImport({projectId,disabled,existingRows,onPrepared,onBusyChange}:{projectId?:string;disabled:boolean;existingRows:number;onPrepared:(preview:AiSpreadsheetPreview)=>void;onBusyChange:(busy:boolean)=>void}) {
  const [open,setOpen]=useState(false);
  const [text,setText]=useState("");
  const [format,setFormat]=useState<"csv"|"text">("text");
  const [fileName,setFileName]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [preview,setPreview]=useState<AiSpreadsheetPreview|null>(null);
  function loading(value:boolean){setBusy(value);onBusyChange(value);}
  async function readFile(file?:File) {
    if(!file)return;
    setError("");
    if(!/\.(csv|txt|tsv)$/i.test(file.name)){setError("Envie CSV ou TXT. Para Excel, salve uma cópia em CSV.");return;}
    if(file.size>AI_SPREADSHEET_MAX_CHARS*4){setError("O arquivo é grande demais. Envie até 150.000 caracteres e 200 produtos por vez.");return;}
    loading(true);
    try {
      const bytes=await file.arrayBuffer();
      let value:string;
      try{value=new TextDecoder("utf-8",{fatal:true}).decode(bytes);}catch{value=new TextDecoder("windows-1252").decode(bytes);}
      if(value.length>AI_SPREADSHEET_MAX_CHARS)throw new Error("Envie até 150.000 caracteres por vez.");
      setText(value);setFormat(/\.(csv|tsv)$/i.test(file.name)?"csv":"text");setFileName(file.name);setPreview(null);
    }catch(e){setError(e instanceof Error?e.message:"Não foi possível ler o arquivo.");}
    finally{loading(false);}
  }
  async function organize() {
    if(busy||disabled||!text.trim())return;
    loading(true);setError("");
    try {
      const response=await fetch("/api/import/prepare-ai",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({text,format,projectId})});
      const data=await response.json().catch(()=>({}));
      if(!response.ok||!data.ok)throw new Error(data.error||"Não foi possível preparar os produtos. Tente novamente.");
      setPreview(data);onPrepared(data);
    }catch(e){setError(e instanceof Error?e.message:"Falha de conexão. Tente novamente.");}
    finally{loading(false);}
  }
  return <section className="mb-4 rounded-card border p-4" style={{borderColor:"var(--line)",background:"var(--bg)"}}>
    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" variant="secondary" disabled={disabled||busy} aria-expanded={open} onClick={()=>setOpen(!open)}><Sparkles size={16}/> Organizar com IA</Button>
      <p className="text-sm" style={{color:"var(--muted)"}}>Envie a planilha do fornecedor ou cole os textos. A IA organiza nas nossas colunas.</p>
    </div>
    {open&&<div className="mt-4 grid gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <label className="focus-within:ring-2 inline-flex cursor-pointer items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium" style={{borderColor:"var(--line)",color:"var(--ink)"}}>
          <Upload size={16}/> Enviar CSV para IA
          <input aria-label="Enviar CSV para IA" className="sr-only" type="file" accept=".csv,.txt,.tsv,text/csv,text/plain" disabled={busy||disabled} onChange={e=>{void readFile(e.target.files?.[0]);e.target.value="";}}/>
        </label>
        {fileName&&<span className="text-xs" style={{color:"var(--muted)"}}>{fileName}</span>}
      </div>
      <label htmlFor="ai-products-input" className="text-sm font-medium" style={{color:"var(--ink)"}}>Planilha ou textos dos produtos</label>
      <Textarea id="ai-products-input" value={text} disabled={busy||disabled} maxLength={AI_SPREADSHEET_MAX_CHARS} className="min-h-40" placeholder={"Cole as colunas ou descreva os produtos. Exemplo:\nProduto simples, SKU 0001-A, nome Pote hermético, custo R$ 12,50, venda R$ 29,90, estoque 5."} onChange={e=>{setText(e.target.value);setFormat("text");setFileName("");setPreview(null);setError("");}}/>
      <p className="text-xs" style={{color:"var(--muted)"}}>Até 200 produtos em CSV ou 50 em texto livre. Dados não informados ficam vazios para você conferir. A preparação substitui o conteúdo da grade e não cadastra os produtos.</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" disabled={busy||disabled||!text.trim()} onClick={organize}>{busy?<Loader2 size={16} className="animate-spin"/>:<Sparkles size={16}/>} {busy?"Organizando produtos…":"Preparar produtos"}</Button>
        {!busy&&existingRows>0&&<span className="text-xs" style={{color:"var(--muted)"}}>A próxima preparação substituirá {existingRows} linha(s) da grade.</span>}
        {busy&&<span role="status" className="text-sm" style={{color:"var(--muted)"}}>Aguarde. Arquivos maiores são organizados em lotes.</span>}
      </div>
      {error&&<p role="alert" className="flex items-start gap-2 rounded-control p-3 text-sm" style={{background:"color-mix(in srgb, var(--danger) 10%, transparent)",color:"var(--danger)"}}><AlertCircle size={16} className="shrink-0 mt-0.5"/>{error}</p>}
      {preview&&<div role="status" className="rounded-control border p-3 text-sm" style={{borderColor:"var(--line)",color:"var(--ink)"}}>
        <p className="font-medium">{preview.rows.length} produto(s) preparado(s). Confira a grade abaixo e clique em Importar quando estiver tudo certo.</p>
        {preview.warnings.filter(w=>w.severity==="warning"&&w.field!=="Custo").length>0&&<details className="mt-2"><summary className="cursor-pointer">Avisos da preparação</summary><ul className="mt-2 list-disc pl-5">{preview.warnings.filter(w=>w.severity==="warning"&&w.field!=="Custo").map((w,i)=><li key={i}>Produto {w.row} · {w.field}: {w.message}</li>)}</ul></details>}
      </div>}
    </div>}
  </section>;
}
