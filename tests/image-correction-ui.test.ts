// @vitest-environment happy-dom
import React, {act,createElement,useState} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {ImageCorrectionForm} from '@/components/ImageCorrectionForm';
import {ImageVersionHistory} from '@/components/ImageVersionHistory';
let container:HTMLDivElement,root:Root;
beforeEach(()=>{vi.stubGlobal('React',React);(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;container=document.createElement('div');document.body.append(container);root=createRoot(container);});
afterEach(async()=>{await act(async()=>root.unmount());container.remove();vi.unstubAllGlobals();});
const button=(text:string)=>Array.from(container.querySelectorAll('button')).find(b=>b.textContent?.includes(text))!;
it('envia somente a referência escolhida para a foto corrigida',async()=>{
 const submit=vi.fn();
 function Form(){const [reason,setReason]=useState('Costas iguais às avaliações');return createElement(ImageCorrectionForm,{reason,onReason:setReason,busy:false,references:[{slot:'3-avaliacoes',label:'Avaliações',publicUrl:'https://cdn/back.png'}],onConfirm:submit,onCancel:()=>{}});}
 await act(async()=>root.render(createElement(Form)));
 await act(async()=>button('Mais opções').click());
 const select=container.querySelector('select')!;
 await act(async()=>{select.value='3-avaliacoes';select.dispatchEvent(new Event('change',{bubbles:true}));});
 await act(async()=>button('Corrigir').click());
 expect(submit).toHaveBeenCalledWith({referenceSlot:'3-avaliacoes'});

});
it('mostra a versão anterior ao lado da atual e restaura sem aprovar automaticamente',async()=>{
 const calls:{url:string,init?:RequestInit}[]=[];const restored=vi.fn();
 vi.stubGlobal('fetch',async(url:string,init?:RequestInit)=>{calls.push({url,init});return new Response(JSON.stringify(init?.method==='POST'?{ok:true}:{ok:true,revisions:[{id:'r1',publicUrl:'https://cdn/old.png',createdAt:'2026-10-28T10:00Z',correctionHistory:'[{"text":"Pernas justas"}]'}]}));});
 await act(async()=>root.render(createElement(ImageVersionHistory,{productId:'p1',slot:'2-especificacoes',currentUrl:'https://cdn/current.png',generating:false,onRestored:restored})));
 await act(async()=>button('Histórico').click());
 expect(container.querySelector('img[alt="Versão anterior"]')?.getAttribute('src')).toBe('https://cdn/old.png');
 expect(container.querySelector('img[alt="Imagem atual"]')?.getAttribute('src')).toBe('https://cdn/current.png');
 expect(container.textContent).toContain('Pernas justas');
 await act(async()=>button('Restaurar esta versão').click());
 expect(JSON.parse(calls.find(c=>c.init?.method==='POST')!.init!.body as string)).toEqual({slot:'2-especificacoes',revisionId:'r1'});
 expect(restored).toHaveBeenCalledOnce();
 expect(container.textContent).toContain('aguardando revisão');
});

it('a galeria preserva foto, pedido e referência se o envio da correção falhar',async()=>{
 const {ProductImagesPanel}=await import('@/components/ProductImagesPanel');
 const requests:any[]=[];
 vi.stubGlobal('fetch',async(_url:string,init?:RequestInit)=>{if(init?.method==='PATCH'){requests.push(JSON.parse(init.body as string));return new Response(JSON.stringify({ok:false,error:'Aguarde a geração atual.'}),{status:409});}throw new Error('fetch inesperado');});
 await act(async()=>root.render(createElement(ProductImagesPanel,{productId:'p1',images:[
  {slot:'2-especificacoes',label:'Especificações',status:'pending_review',publicUrl:'https://cdn/base.png',updatedAt:'2026-10-28T10:00Z'},
  {slot:'3-avaliacoes',label:'Avaliações',status:'approved',publicUrl:'https://cdn/back.png',updatedAt:'2026-10-28T10:00Z'}
 ],categories:[],currentCategoryId:null,manualReferenceMode:false,manualReferencePhoto1Url:null,manualReferencePhoto2Url:null})));
 await act(async()=>container.querySelector<HTMLButtonElement>('button[title^="Rejeitar"]')!.click());
 const field=container.querySelector<HTMLTextAreaElement>('[aria-label="Pedido de correção"]')!;
 await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(field,'Costas iguais às avaliações');field.dispatchEvent(new Event('input',{bubbles:true}));});
 await act(async()=>button('Mais opções').click());
 const select=container.querySelector<HTMLSelectElement>('[aria-label="Referência para a correção"]')!;
 await act(async()=>{select.value='3-avaliacoes';select.dispatchEvent(new Event('change',{bubbles:true}));});
 await act(async()=>button('Corrigir').click());
 expect(requests[0]).toMatchObject({slot:'2-especificacoes',reason:'Costas iguais às avaliações',referenceSlot:'3-avaliacoes'});
 expect(field.value).toBe('Costas iguais às avaliações');expect(select.value).toBe('3-avaliacoes');
 expect(container.querySelector('a[href="https://cdn/base.png"]')).not.toBeNull();
 expect(container.textContent).toContain('Aguarde a geração atual.');
});

it('abre direto no pedido e permite corrigir sem escolher referência ou escopo',async()=>{
 const submit=vi.fn();
 await act(async()=>root.render(createElement(ImageCorrectionForm,{reason:'Deixe as pernas justas',onReason:()=>{},busy:false,references:[{slot:'3-avaliacoes',label:'Avaliações',publicUrl:'https://cdn/back.png'}],onConfirm:submit,onCancel:()=>{}})));
 expect(container.querySelector('textarea')).not.toBeNull();
 expect(container.querySelector('select')).toBeNull();
 expect(container.querySelector('input[type=checkbox]')).toBeNull();
 await act(async()=>button('Corrigir').click());
 expect(submit).toHaveBeenCalledWith({referenceSlot:''});
 await act(async()=>button('Mais opções').click());
 expect(container.querySelector('select')).not.toBeNull();
 expect(container.querySelectorAll('input[type=radio]')).toHaveLength(0);
});
