/** Exclusively the visualization scopes selected in the independent Bling app. */
export const READONLY_BLING_SCOPES: Readonly<Record<string, string>> = Object.freeze({
    '1563512': 'Borderos', '98315': 'Caixas e Bancos', '363953167': 'Categoria de Produtos', '875116881': 'Categorias Receitas e Despesas', '98308': 'Clientes e Fornecedores', '875116885': 'Contas Contábeis', '104142': 'Contas a Pagar', '104163': 'Contas a Receber', '98314': 'Controle de Estoque', '101584': 'Nota de Serviço', '98313': 'Notas Fiscais', '107041': 'Notas de Entrada', '575904': 'Pedidos de Compra', '98310': 'Pedidos de Venda', '98309': 'Produtos', '393720': 'Propostas Comerciais', '13645013013': 'Dados básicos da empresa',
});
export function validateReadonlyScopes(scope: unknown): string[] {
    if (typeof scope !== 'string' || !scope.trim() || scope.length > 4096)
        throw new Error('Escopos de consulta não verificados.');
    const ids = scope.trim().split(/\s+/);
    if (ids.some(id => !Object.hasOwn(READONLY_BLING_SCOPES, id)))
        throw new Error('Escopos de consulta não verificados.');
    return [...new Set(ids)];
}
