import ExcelJS from "exceljs";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { addPricingSheet, addGuideSheet, buildMlSheetRow, SHOPEE_BANNER, salePriceFormula } from "../lib/pricing-sheet";

// Integration check with a real spreadsheet engine. Run with:
// npx tsx scripts/verify-pricing-sheet-recalculation.ts source.xlsx output-directory
async function main() {
  const [source, directory] = process.argv.slice(2);
  assert(source && directory, "Provide source.xlsx and output-directory");
  const input = join(directory, "input");
  const output = join(directory, "recalculated");
  mkdirSync(input, { recursive: true });
  mkdirSync(output, { recursive: true });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(source);
  const reference = new ExcelJS.Workbook();
  const banner = addPricingSheet(reference, "Reference", []).getCell("A1").value;
  for (const sheet of workbook.worksheets) {
    if (!String(sheet.getCell("O3").value).includes("Preço de venda")) continue;
    sheet.getCell("A1").value = sheet.name === "Shopee" ? SHOPEE_BANNER : banner;
    sheet.getCell("O3").value = "✏ Preço de venda";
    sheet.getCell("AP3").value = "✏ Preço manual (opcional)";
    sheet.getColumn("AP").width = 22;
    sheet.getCell("AP3").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFC000" } };
    for (let line = 4; line <= sheet.rowCount; line++) {
      const price = sheet.getRow(line).getCell("O");
      const saved = price.type === ExcelJS.ValueType.Formula ? price.result : price.value;
      assert.equal(typeof saved, "number");
      price.protection = { locked: false };
      price.value = { formula: salePriceFormula(line, saved as number), result: saved as number };
      sheet.getCell(`AP${line}`).value = null;
      sheet.getCell(`AP${line}`).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF2CC" } };
      sheet.getCell(`AP${line}`).protection = { locked: false };
      sheet.getCell(`AP${line}`).numFmt = 'R$ #,##0.00';
    }
  }
  const guide = workbook.getWorksheet("Como preencher");
  if (guide) workbook.removeWorksheet(guide.id);
  addGuideSheet(workbook);
  workbook.calcProperties.fullCalcOnLoad = true;


  // Also exercise a sheet created by the current code, beyond repairing the attachment.
  addPricingSheet(workbook, "Regression", [buildMlSheetRow({ sku: "TEST", productName: "Test", cost: 50,
    suggestedPrice: 100, marketplaceFeeAmount: 12, fixedFeeAmount: 2, shippingCostAmount: 8,
    taxPercent: 7, desiredMarginPercent: 15 } as never)]);
  const dataSheets = workbook.worksheets.filter(s => String(s.getCell("O3").value).includes("Preço de venda") && s.rowCount > 3);
  await workbook.xlsx.writeFile(join(input, "baseline.xlsx"));
  for (const s of dataSheets) s.getCell("J2").value = 0.10;
  await workbook.xlsx.writeFile(join(input, "imposto.xlsx"));
  for (const s of dataSheets) s.getCell("T2").value = 0.20;
  await workbook.xlsx.writeFile(join(input, "margem.xlsx"));
  await workbook.xlsx.writeFile(join(input, "corrigida.xlsx"));
  for (const s of dataSheets) for (let r = 4; r <= s.rowCount; r++) s.getRow(r).getCell("AP").value = 90;
  await workbook.xlsx.writeFile(join(input, "preco.xlsx"));
  for (const s of dataSheets) for (let r = 4; r <= s.rowCount; r++) s.getRow(r).getCell("AP").value = null;
  await workbook.xlsx.writeFile(join(input, "restaurado.xlsx"));
  for (const s of dataSheets) s.getCell("T4").value = 0.25;
  await workbook.xlsx.writeFile(join(input, "individual.xlsx"));
  for (const s of dataSheets) for (let r = 4; r <= s.rowCount; r++) s.getRow(r).getCell("O").value = 90;
  await workbook.xlsx.writeFile(join(input, "direto.xlsx"));
  const profile = join(directory, "lo-profile");
  mkdirSync(join(profile, "user"), { recursive: true });
  writeFileSync(join(profile, "user", "registrymodifications.xcu"), '<oor:items xmlns:oor="http://openoffice.org/2001/registry"><item oor:path="/org.openoffice.Office.Calc/Formula/Load"><prop oor:name="OOXMLRecalcMode" oor:op="fuse"><value>0</value></prop></item></oor:items>');
  for (const file of ["corrigida", "baseline", "imposto", "margem", "preco", "restaurado", "individual", "direto"]) {
    execFileSync(process.env.LIBREOFFICE_BIN || "soffice", [`-env:UserInstallation=file://${profile}`, "--headless", "--convert-to", "xlsx", "--outdir", output, join(input, `${file}.xlsx`)], { timeout: 60000 });
  }
  const books = await Promise.all(["baseline", "imposto", "margem", "preco", "restaurado", "individual", "direto"].map(async file => {
    const book = new ExcelJS.Workbook(); await book.xlsx.readFile(join(output, `${file}.xlsx`)); return book;
  }));
  let checked = 0;
  const number = (sheet: ExcelJS.Worksheet, cell: string) => {
    const c = sheet.getCell(cell); const value = c.type === ExcelJS.ValueType.Formula ? c.result : c.value;
    assert.equal(typeof value, "number", `${sheet.name}:${cell} is not numeric (${JSON.stringify(value)})`);
    return value as number;
  };
  for (const sheet of dataSheets) {
    const [b, tax, margin, price, restored, individual, direct] = books.map(book => book.getWorksheet(sheet.name)!);
    for (let r = 4; r <= sheet.rowCount; r++) {
      const cell = (col: string) => `${col}${r}`;
      assert.equal(number(tax, cell("AJ")), 0.10);
      assert.equal(number(margin, cell("AM")), 0.20);
      assert(number(tax, cell("O")) > number(b, cell("O")), `Tax did not update sale price ${sheet.name}:${r}`);
      assert(number(margin, cell("O")) > number(tax, cell("O")), `Desired margin did not update sale price ${sheet.name}:${r}`);
      assert(number(margin, cell("S")) >= 0.20, `Did not reach 20%: ${sheet.name}:${r} = ${number(margin, cell("S"))}`);
      assert.equal(number(price, cell("O")), 90);
      assert.equal(number(restored, cell("O")), number(margin, cell("O")));
      assert.equal(number(individual, cell("AM")), r === 4 ? 0.25 : 0.20);
      if (r === 4) assert(number(individual, cell("S")) >= 0.25);
      // LibreOffice may remove sheet protection when converting; either way the price must be editable.
      const protectedSheet = (direct as unknown as { sheetProtection?: { sheet?: boolean } }).sheetProtection?.sheet;
      assert(!protectedSheet || direct.getCell(cell("O")).protection?.locked === false);
      assert.equal(number(direct, cell("O")), 90);
      assert.equal(number(direct, cell("P")), number(price, cell("P")));
      assert.equal(number(direct, cell("R")), number(price, cell("R")));
      checked++;
    }
  }
  const deliverable = new ExcelJS.Workbook();
  await deliverable.xlsx.readFile(join(output, "corrigida.xlsx"));
  const regression = deliverable.getWorksheet("Regression");
  if (regression) deliverable.removeWorksheet(regression.id);
  deliverable.calcProperties.fullCalcOnLoad = true;
  await deliverable.xlsx.writeFile(join(output, "corrigida.xlsx"));
  console.log(`PASS: real LibreOffice recalculation checked ${checked} rows for tax, desired margin and manual price.`);
  console.log(`Corrected workbook: ${join(output, "corrigida.xlsx")}`);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
