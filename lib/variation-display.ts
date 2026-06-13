// Helpers para ler/exibir variacoes a partir do nome no formato de atributos
// ("Cor:Branca", "Cor:Rosa com Cinza", "Cor:Preto;Tamanho:P"). Usado tanto na
// pagina do produto (painel de variacoes) quanto no prompt da IA (descricao do
// pai citando as opcoes disponiveis).

export type VariationAttribute = { key: string; value: string };

export function variationAttributes(name: string | null | undefined): VariationAttribute[] {
  const text = String(name ?? "").trim();
  if (!/^[^:;]{1,30}:[^:;]+(;[^:;]{1,30}:[^:;]+)*$/.test(text)) return [];
  return text
    .split(";")
    .map((pair) => {
      const separator = pair.indexOf(":");
      return { key: pair.slice(0, separator).trim(), value: pair.slice(separator + 1).trim() };
    })
    .filter((attr) => attr.key && attr.value);
}

// Rotulo curto da variacao: os valores dos atributos ("Branca" ou "Branca / P").
// Se o nome nao estiver em formato de atributos, devolve o proprio nome.
export function variationLabel(name: string | null | undefined): string {
  const attrs = variationAttributes(name);
  if (attrs.length) return attrs.map((attr) => attr.value).join(" / ");
  return String(name ?? "").trim();
}
