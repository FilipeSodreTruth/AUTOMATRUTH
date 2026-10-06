/** Google Sheets: preço e margem editáveis sem perder a fórmula de preço.
 * Cole em Extensões > Apps Script e execute instalarPrecificacao uma vez.
 * Alterar a margem da aba retoma o automático em todos os produtos;
 * alterar a margem do produto retoma o automático apenas naquele produto.
 */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Precificação')
    .addItem('Ativar preço e margem editáveis', 'instalarPrecificacao').addToUi();
}
function abaPrecificacao(sheet) {
  return String(sheet.getRange('O3').getValue()).indexOf('Preço de venda') >= 0;
}
function formulaPreco(linha) {
  return '=IF(ISNUMBER($AP' + linha + '),$AP' + linha +
    ',IF(AND(ISNUMBER($AM' + linha + '),ISNUMBER($AF' + linha + '),$AF' + linha +
    '<999999999),(ROUNDUP(ROUND($AF' + linha + '*100,4),0)+2)/100,$AQ' + linha + '))';
}
function instalarPrecificacao() {
  var sheets = SpreadsheetApp.getActive().getSheets();
  sheets.forEach(function(sheet) {
    if (!abaPrecificacao(sheet)) return;
    if (sheet.getMaxColumns() < 43) sheet.insertColumnsAfter(sheet.getMaxColumns(), 43 - sheet.getMaxColumns());
    // A coluna AQ pertence exclusivamente a este script. Nao sobrescrever dados existentes.
    var marker = sheet.getRange('AQ3').getValue();
    if (marker && marker !== 'aux: preço salvo (script)') throw new Error('A coluna AQ já contém dados em ' + sheet.getName());
    var count = sheet.getLastRow() - 3;
    if (count <= 0) return;
    var prices = sheet.getRange(4, 15, count, 1).getValues();
    var formulas = sheet.getRange(4, 15, count, 1).getFormulas();
    var manual = sheet.getRange(4, 42, count, 1).getValues();
    var saved = sheet.getRange(4, 43, count, 1).getValues();
    for (var index = 0; index < count; index++) {
      if (typeof prices[index][0] !== 'number') continue;
      if (!marker) saved[index][0] = prices[index][0];
      if (!formulas[index][0]) manual[index][0] = prices[index][0];
    }
    sheet.getRange('AP3').setValue('aux: preço manual (script)');
    sheet.getRange('AQ3').setValue('aux: preço salvo (script)');
    sheet.getRange(4, 42, count, 1).setValues(manual);
    sheet.getRange(4, 43, count, 1).setValues(saved);
    sheet.getRange(4, 15, count, 1).setFormulas(prices.map(function(price, index) {
      return [typeof price[0] === 'number' ? formulaPreco(index + 4) : formulas[index][0]];
    }));
    sheet.getRange('O3').setValue('✏ Preço de venda');
    sheet.getRange(4, 15, count, 1).setBackground('#fff2cc');
    sheet.hideColumns(42, 2);
    sheet.getRange('A1').setValue('PREÇO E MARGEM EDITÁVEIS: digite o preço de venda para usar um valor manual. Altere a margem desejada do produto para voltar ao automático nessa linha. Altere a margem desejada na linha 2 para aplicar o automático a todos os produtos. Apague o preço de venda para voltar ao automático. Impostos e custos recalculam mantendo o modo atual.');
  });
}
function onEdit(event) {
  if (!event || !event.range) return;
  var range = event.range;
  var sheet = range.getSheet();
  if (!abaPrecificacao(sheet) || sheet.getRange('AQ3').getValue() !== 'aux: preço salvo (script)') return;
  var firstColumn = range.getColumn();
  var lastColumn = range.getLastColumn();
  var firstRow = range.getRow();
  var lastRow = range.getLastRow();
  // Margem global: o pedido explicito de uma nova margem retoma o automatico para todos.
  if (firstColumn <= 20 && lastColumn >= 20) {
    var start = firstRow <= 2 && lastRow >= 2 ? 4 : Math.max(4, firstRow);
    var end = firstRow <= 2 && lastRow >= 2 ? sheet.getLastRow() : lastRow;
    if (end >= start) {
      if (firstRow <= 2 && lastRow >= 2) sheet.getRange(start, 20, end - start + 1, 1).clearContent();
      sheet.getRange(start, 42, end - start + 1, 1).clearContent();
      for (var row = start; row <= end; row++) sheet.getRange(row, 15).setFormula(formulaPreco(row));
    }
  }
  if (firstColumn <= 15 && lastColumn >= 15) {
    for (var line = Math.max(4, firstRow); line <= lastRow; line++) {
      var price = sheet.getRange(line, 15);
      // Uma formula colada pelo usuario nao e uma entrada manual.
      if (price.getFormula()) continue;
      var value = price.getValue();
      if (value !== '' && (typeof value !== 'number' || !isFinite(value) || value < 0)) continue;
      sheet.getRange(line, 42).setValue(value);
      price.setFormula(formulaPreco(line));
    }
  }
}
