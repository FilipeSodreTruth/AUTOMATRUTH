"use client";
import { useState } from 'react';
import { Button } from '@/components/ui';
import { correctionHistoryOf } from '@/scripts/image-edit-context.mjs';
type Revision={id:string;publicUrl:string;createdAt:string;correctionHistory:string|null;referenceUrls?:string|null};
export function ImageVersionHistory({productId,slot,currentUrl,generating,onRestored}: {
  productId:string;slot:string;currentUrl:string;generating:boolean;onRestored:()=>void|Promise<void>;
}) {
  const [open,setOpen]=useState(false),[loading,setLoading]=useState(false),[restoring,setRestoring]=useState(false);
  const [revisions,setRevisions]=useState<Revision[]>([]),[selected,setSelected]=useState(''),[message,setMessage]=useState('');
  const version=revisions.find(r=>r.id===selected);
  async function load() {
    setLoading(true);setMessage('');
    try {
      const response=await fetch(`/api/products/${productId}/images/history?slot=${encodeURIComponent(slot)}`);
      const data=await response.json();
      if(!response.ok || !data.ok)throw new Error(data.error || 'Não foi possível carregar o histórico.');
      setRevisions(data.revisions);setSelected((data.revisions.find((r:Revision)=>r.publicUrl!==currentUrl)||data.revisions[0])?.id||'');
    }catch(error){setMessage(error instanceof Error?error.message:'Falha ao carregar o histórico.');}finally{setLoading(false);}
  }
  async function restore() {
    if(!version || restoring || generating)return;
    setRestoring(true);setMessage('');
    try {
      const response=await fetch(`/api/products/${productId}/images/history`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({slot,revisionId:version.id})});
      const data=await response.json();
      if(!response.ok || !data.ok)throw new Error(data.error || 'Não foi possível restaurar a versão.');
      await onRestored();setMessage('Versão restaurada, aguardando revisão.');
    }catch(error){setMessage(error instanceof Error?error.message:'Falha ao restaurar a versão.');}finally{setRestoring(false);}
  }
  let references:string[]=[];
  try { const parsed=JSON.parse(version?.referenceUrls || '[]');if(Array.isArray(parsed))references=parsed.filter((u:unknown)=>typeof u==='string'); }catch{/* versões antigas sem referências */}
  return <div className="space-y-2 text-xs">
    <button type="button" className="underline" aria-expanded={open} onClick={()=>{setOpen(!open);if(!open)void load();}}>Histórico de versões</button>
    {open && <div className="space-y-2 rounded-card border p-2" style={{borderColor:'var(--line)',background:'var(--panel)'}}>
      {loading?<p>Carregando versões...</p>:revisions.length===0?<p>O histórico começa na próxima correção. As versões antigas sobrescritas não estão disponíveis.</p>:<>
        <label className="block">Versão para comparar<select aria-label="Versão para comparar" className="mt-1 w-full rounded-control border p-1" style={{borderColor:'var(--line)',background:'var(--panel)'}} value={selected} onChange={e=>setSelected(e.target.value)}>
          {revisions.map((r,i)=><option key={r.id} value={r.id}>{new Date(r.createdAt).toLocaleString('pt-BR')}{r.publicUrl===currentUrl?' — atual':` — versão ${revisions.length-i}`}</option>)}
        </select></label>
        {version && <>
          <div className="grid grid-cols-2 gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <div><p>Versão selecionada</p><a href={version.publicUrl} target="_blank" rel="noreferrer"><img src={version.publicUrl} alt="Versão anterior" className="aspect-square w-full object-contain" /></a></div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <div><p>Atual</p><a href={currentUrl} target="_blank" rel="noreferrer"><img src={currentUrl} alt="Imagem atual" className="aspect-square w-full object-contain" /></a></div>
          </div>
          <div><p className="font-medium">Pedidos desta versão</p>{correctionHistoryOf(version).length? <ul className="list-disc space-y-1 pl-4">{correctionHistoryOf(version).map((r,i)=><li key={r.id || i}>{r.text}</li>)}</ul>:<p>Geração inicial ou versão anterior ao registro de pedidos.</p>}</div>
          {references.length>0 && <div className="flex flex-wrap gap-2">{references.map((url,i)=><a key={url} href={url} target="_blank" rel="noreferrer" className="underline">Referência {i+1}</a>)}</div>}
          <Button variant="secondary" className="h-auto min-h-8 w-full px-2 py-1 text-xs" disabled={restoring||generating||version.publicUrl===currentUrl} onClick={restore}>{restoring?'Restaurando...':'Restaurar esta versão'}</Button>
        </>}
      </>}
      {message && <p role="status">{message}</p>}
    </div>}
  </div>;
}
