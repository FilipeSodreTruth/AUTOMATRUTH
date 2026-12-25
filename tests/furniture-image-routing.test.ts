import { describe, expect, it } from 'vitest';
import { enginesOf, imageSetOf, parseImageSet, requiredSlotsOf, roboSlots, pendingRoboSlots, validImageSlot, readyFurnitureBase } from '@/lib/image-sets';
import { countsAsRequiredPhoto } from '@/lib/image-roles';
import { pendingWorkerSlots } from '@/lib/text-image-eligibility';

const slots = ['1-moveis-fundo-branco', '2-moveis-ambientada', '3-moveis-editorial', '4-moveis-especificacoes', '5-moveis-detalhes', '6-moveis-acabamento'];
describe('roteamento fixo de Móveis', () => {
  it('aceita o conjunto e entrega exatamente seis slots ao Codex, inclusive com o filtro fotográfico antigo', () => {
    expect(parseImageSet('moveis')).toBe('moveis');
    expect(enginesOf('moveis', 'robo')).toEqual(slots);
    expect(roboSlots('moveis', 'photographic')).toEqual(slots);
    expect(requiredSlotsOf('moveis')).toEqual(slots);
  });
  it('não cobra nenhuma imagem do worker pago', () => {
    expect(enginesOf('moveis', 'pago')).toEqual([]);
    expect(pendingWorkerSlots([], Date.now(), { imageSet: 'moveis' })).toEqual([]);
  });
  it('respeita slots explícitos, sem aceitar sétimo, legados ou referência extra', () => {
    expect(roboSlots('moveis', 'photographic', '6-moveis-acabamento,2-moveis-ambientada,7-moveis-extra,5-referencia-1,1-fundo-branco')).toEqual(['2-moveis-ambientada', '6-moveis-acabamento']);
  });
  it('continua protegendo cliente e preserva quatro slots dos conjuntos existentes', () => {
    expect(imageSetOf({ imageSet: 'moveis', owner: { clientAccountId: 'client' } })).toBe('padrao');
    expect(requiredSlotsOf('padrao')).toHaveLength(4);
    expect(requiredSlotsOf('roupa')).toHaveLength(4);
  });
  it('fotos de outro conjunto não completam Móveis nem o contrário', () => {
    expect(countsAsRequiredPhoto('1-fundo-branco', 'moveis')).toBe(false);
    expect(countsAsRequiredPhoto('6-moveis-acabamento', 'moveis')).toBe(true);
    expect(countsAsRequiredPhoto('6-moveis-acabamento', 'padrao')).toBe(false);
    expect(countsAsRequiredPhoto('extra-1', 'moveis')).toBe(true);
    expect(countsAsRequiredPhoto('5-referencia-1', 'moveis')).toBe(false);
  });
  it('preserva a contagem configurável dos projetos antigos e isola os conjuntos', () => {
    expect(countsAsRequiredPhoto('5-referencia-1', 6, 'padrao')).toBe(true);
    expect(countsAsRequiredPhoto('5-referencia-1', 4, 'padrao')).toBe(false);
    expect(countsAsRequiredPhoto('1-fundo-branco', 6, 'moveis')).toBe(false);
    expect(countsAsRequiredPhoto('6-moveis-acabamento', 6, 'moveis')).toBe(true);
    expect(countsAsRequiredPhoto('tabela-medidas', 6)).toBe(false);
  });
  it('slots devolvidos para queued voltam ao robô e descartados continuam fora', () => {
    expect(pendingRoboSlots('moveis', [{slot: slots[5], status: 'queued', updatedAt: new Date()}], Date.now())).toContain(slots[5]);
    expect(pendingRoboSlots('moveis', [{slot: slots[5], status: 'discarded', updatedAt: new Date()}], Date.now())).not.toContain(slots[5]);
  });
  it('bloqueia ambientada sem capa gerada; depois aceita exatamente essa URL como base', () => {
    expect(pendingRoboSlots('moveis', [], 100, 'photographic')).toEqual([slots[0], ...slots.slice(2)]);
    const cover = { slot: slots[0], status: 'pending_review', publicUrl: 'https://cdn/base-v1.png', updatedAt: new Date(90) };
    expect(readyFurnitureBase([cover])).toBe(cover);
    expect(pendingRoboSlots('moveis', [cover], 100, 'photographic')).toEqual(slots.slice(1));
    expect(readyFurnitureBase([{ ...cover, status: 'rejected' }])).toBeNull();
  });
  it('capa dispensada continua sendo base intermediária do hover, sem gerar outra capa', () => {
    const cover = { slot: slots[0], status: 'discarded', publicUrl: 'https://cdn/base.png', updatedAt: new Date(90) };
    expect(readyFurnitureBase([cover])).toBe(cover);
    expect(pendingRoboSlots('moveis', [cover], 100)).toEqual(slots.slice(1));
  });
  it('ignora foto ambientada de uma versão anterior da capa', () => {
    const cover = { slot: slots[0], status: 'approved', publicUrl: 'https://cdn/base-v2.png', updatedAt: new Date(90) };
    const ambient = { slot: slots[1], status: 'approved', publicUrl: 'https://cdn/amb.png', refImageUrl: 'https://cdn/base-v1.png', updatedAt: new Date(90) };
    expect(pendingRoboSlots('moveis', [cover, ambient], 100)).toContain(slots[1]);
    expect(pendingRoboSlots('moveis', [cover, { ...ambient, refImageUrl: cover.publicUrl }], 100)).not.toContain(slots[1]);
  });
  it('recusa extras de referência e slots estrangeiros no contrato Móveis', () => {
    expect(validImageSlot('moveis', slots[5])).toBe(true);
    expect(validImageSlot('moveis', '7-moveis-extra')).toBe(false);
    expect(validImageSlot('moveis', '5-referencia-1')).toBe(false);
    expect(validImageSlot('padrao', slots[5])).toBe(false);
    expect(validImageSlot('padrao', '5-referencia-1')).toBe(true);
  });
});
