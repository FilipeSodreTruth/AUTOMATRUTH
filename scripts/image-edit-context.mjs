// Contrato puro compartilhado pelo servidor e pelo robô local.
export function correctionHistoryOf(image = {}) {
  let entries = [];
  try { entries = JSON.parse(image.correctionHistory || '[]'); } catch { /* legado */ }
  if (!Array.isArray(entries)) entries = [];
  entries = entries.filter(x => x && typeof x.text === 'string' && x.text.trim()).map(x => ({ ...x, scope: x.scope === 'product' ? 'product' : 'image' }));
  if (entries.length) return entries;
  const legacy = String(image.promptUsed || '').match(/CORRECAO PEDIDA PELO REVISOR[^\n]*\n"([^]*?)"\n/);
  return legacy ? [{ id: `legacy-${image.slot || 'image'}`, text: legacy[1], scope: 'image', createdAt: '1970-01-01T00:00:00.000Z' }] : [];
}

export function appendCorrection(history, entry) {
  const previous = correctionHistoryOf({ correctionHistory: history });
  return [...previous, { ...entry, text: String(entry.text || '').trim(), scope: entry.scope === 'product' ? 'product' : 'image' }];
}

function instructions(image = {}) {
  // Cada foto mantém apenas seus próprios pedidos, em ordem cronológica.
  const own = correctionHistoryOf(image).filter(x => !x.sourceSlot || x.sourceSlot === image.slot).map(x => ({ ...x, sourceSlot: image.slot }));
  if (image.rejectionReason && !own.some(x => x.text === image.rejectionReason)) {
    own.push({ id: 'pending', text: image.rejectionReason, scope: 'image', createdAt: '9999' });
  }
  const seen = new Set();
  return own.sort((a,b) => String(a.createdAt || '').localeCompare(String(b.createdAt || ''))).filter(x => {
    const key = x.id || `${x.createdAt}:${x.text}`;
    if (seen.has(key)) return false;
    seen.add(key); return true;
  });
}

export function imageCorrectionText(image = {}) {
  if (image.correctionRequested === false) return '';
  return instructions(image).map(x => x.text).join('\n');
}

export function buildImageEditContext({ image = {}, referenceUrls = [] } = {}) {
  if (!image.publicUrl || image.correctionRequested === false) return null;
  const entries = instructions(image);
  const selected = [...new Set(entries.map(x => x.referenceUrl).filter(Boolean))].filter(url => url !== image.publicUrl);
  const originals = [...new Set(referenceUrls)].filter(url => url && url !== image.publicUrl && !selected.includes(url));
  const urls = [image.publicUrl, ...selected, ...originals];
  const roles = [
    'Imagem 1: FOTO A EDITAR. Preserve enquadramento, composição, identidade visual, textos e partes corretas, exceto onde a correção exigir mudança.',
    ...selected.map((url, index) => `Imagem ${index + 2}: REFERÊNCIA ESCOLHIDA PELO REVISOR. Use somente para o detalhe solicitado; não copie layout, textos ou cenário.`),
    ...originals.map((url, index) => `Imagem ${index + 2 + selected.length}: FOTO ORIGINAL DO PRODUTO. Confirme cor, construção e detalhes reais sem recriar o anúncio.`),
  ];
  const requests = entries.map((entry, index) => {
    const ref = urls.indexOf(entry.referenceUrl);
    return `${index + 1}. ${entry.text}${ref >= 0 ? ` (referência visual: Imagem ${ref + 1}${entry.referenceSlot ? `, ${entry.referenceSlot}` : ''})` : ''}`;
  });
  const prompt = [
    'EDITE A PRIMEIRA IMAGEM ANEXADA. Faça as correções solicitadas e preserve o restante. Não gere uma composição nova.',
    'As orientações estão em ordem cronológica: em conflito, a mais recente prevalece. Características confirmadas pelo revisor prevalecem sobre interpretações anteriores e sobre o brief antigo. Preserve as correções anteriores que não foram substituídas.',
    '', ...roles, '', 'CORREÇÕES ACUMULADAS:',
    ...(requests.length ? requests : ['Refaça a imagem preservando a identidade visual e a fidelidade ao produto, corrigindo defeitos visuais.']),
    '', 'Confira cada pedido no resultado. Não invente características do produto. Mantenha o formato e a proporção da foto a editar.',
  ].join('\n');
  return { baseUrl: image.publicUrl, referenceUrls: urls, prompt, corrections: entries };
}

// Primeira geração: usa apenas os pedidos da própria foto, sem uma base de edição.
export function buildImageGenerationContext({ image = {}, referenceUrls = [] } = {}) {
  if (image.correctionRequested === false) return null;
  const entries = instructions(image);
  if (!entries.length) return null;
  const selected = [...new Set(entries.map(x => x.referenceUrl).filter(Boolean))];
  const originals = [...new Set(referenceUrls)].filter(url => url && !selected.includes(url));
  const urls = [...selected, ...originals];
  const prompt = [
    'PEDIDOS DO REVISOR PARA ESTA FOTO: prevalecem sobre interpretações do planejamento antigo. Em conflito, a orientação mais recente prevalece.',
    ...selected.map((url, i) => `Imagem ${i + 1}: REFERÊNCIA ESCOLHIDA DO DETALHE. Use somente o detalhe confirmado, sem copiar layout, textos ou cenário.`),
    ...(selected.length ? originals.map((url, i) => `Imagem ${i + selected.length + 1}: FOTO ORIGINAL DO PRODUTO.`) : []),
    ...entries.map((entry, i) => `${i + 1}. ${entry.text}${entry.referenceUrl ? ` (referência: Imagem ${urls.indexOf(entry.referenceUrl) + 1})` : ''}`),
  ].join('\n');
  return { referenceUrls: selected.length ? urls : [], prompt, corrections: entries };
}
