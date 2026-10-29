import { describe, it, expect } from 'vitest';
import { appendCorrection, buildImageEditContext, correctionHistoryOf, imageCorrectionText, buildImageGenerationContext } from '../scripts/image-edit-context.mjs';

const first = { id: 'a', text: 'Pernas justas até o tornozelo', createdAt: '2026-10-28T10:00:00Z', scope: 'image' };
const second = { id: 'b', text: 'Remover a faixa no meio', createdAt: '2026-10-28T11:00:00Z', scope: 'image', referenceSlot: '3-avaliacoes', referenceUrl: 'https://cdn/avaliacoes.png' };
const row = (history) => ({ slot: '2-especificacoes', publicUrl: 'https://cdn/rejeitada.png', correctionHistory: JSON.stringify(history) });

describe('contexto de edição', () => {
 it('mantém o caimento corrigido quando o próximo pedido remove uma faixa', () => {
  const history = appendCorrection(JSON.stringify([first]), second);
  const edit = buildImageEditContext({ image: row(history), referenceUrls: ['https://cdn/produto.jpg'] });
  expect(edit.prompt).toContain('Pernas justas até o tornozelo');
  expect(edit.prompt).toContain('Remover a faixa no meio');
  expect(edit.referenceUrls).toEqual(['https://cdn/rejeitada.png', 'https://cdn/avaliacoes.png', 'https://cdn/produto.jpg']);
  expect(edit.prompt).toContain('Imagem 1');
  expect(edit.prompt).toContain('Imagem 2');
  expect(edit.prompt).toContain('Imagem 3');
  expect(edit.prompt).toMatch(/mais recente.*prevalece/i);
 });
 it('mantém os pedidos na ordem mesmo com um sinalizador antigo de substituição', () => {
  const history = appendCorrection(JSON.stringify([first]), { ...second, replacePrevious: true });
  const edit = buildImageEditContext({ image: row(history) });
  expect(history).toHaveLength(2);
  expect(edit.prompt).toContain(first.text);
  expect(edit.prompt).toContain(second.text);
 });
 it('não herda pedidos de outras fotos, mesmo os antigos marcados para o produto', () => {
  const siblings = [row([first]), { slot: '4-ambientada', correctionHistory: JSON.stringify([{ ...second, scope: 'product' }]) }];
  expect(imageCorrectionText({slot:'1-fundo-branco'})).toBe('');
  expect(buildImageEditContext({ image: { slot: '1-fundo-branco', publicUrl: 'https://cdn/base.png' }, siblings }).prompt).not.toContain(second.text);
 });
 it('não transforma as alternativas originais em edição na primeira geração', () => {
  expect(buildImageEditContext({ image: { publicUrl: null }, referenceUrls: ['https://cdn/frente.jpg'] })).toBeNull();
 });
 it('recupera a última correção legada do prompt salvo', () => {
  const image = { slot: '2-especificacoes', promptUsed: 'CORRECAO PEDIDA PELO REVISOR (PRIORIDADE MAXIMA): anterior rejeitada\n"O MACACÃO É JUSTO"\n\nVoce e um designer' };
  expect(correctionHistoryOf(image).map(x => x.text)).toEqual(['O MACACÃO É JUSTO']);
 });
 it('a edição não reinsere o planejamento antigo contraditório', () => {
  const edit = buildImageEditContext({ image: { ...row([first]), promptUsed: 'Barra de pernas reta; folgada' } });
  expect(edit.prompt).not.toContain('Barra de pernas reta');
  expect(edit.prompt).toMatch(/preserv/i);
 });
});
it('mantém a sequência dos pedidos quando uma característica é corrigida novamente',()=>{
 const shared={...first,id:'shared',scope:'product',text:'Alça cruzada'};
 const newest={...second,createdAt:'2026-10-28T12:00:00Z',text:'Alças paralelas',replacePrevious:true};
 const edit=buildImageEditContext({image:row([shared,newest]),siblings:[row([shared,newest])]});
 expect(edit.prompt).toContain('Alças paralelas');
 expect(edit.corrections.map(entry=>entry.text)).toEqual(['Alça cruzada','Alças paralelas']);
 expect(edit.prompt).toMatch(/mais recente.*prevalece/i);
});

it('a primeira geração usa só pedidos da própria foto e sua referência escolhida',()=>{
 const siblings=[row([{...second,scope:'product'}])];
 expect(buildImageGenerationContext({image:{slot:'4-ambientada'},siblings,referenceUrls:['https://cdn/produto.jpg']})).toBeNull();
 const context=buildImageGenerationContext({image:row([second]),siblings,referenceUrls:['https://cdn/produto.jpg']});
 expect(context.referenceUrls).toEqual(['https://cdn/avaliacoes.png','https://cdn/produto.jpg']);
 expect(context.corrections.map(entry=>entry.text)).toEqual(['Remover a faixa no meio']);
 expect(context.prompt).not.toContain('FOTO A EDITAR');
});
it('trocar a ideia de uma foto existente não transforma a nova geração em correção da composição antiga',()=>{
 expect(buildImageEditContext({image:{...row([first]),correctionRequested:false}})).toBeNull();
});
