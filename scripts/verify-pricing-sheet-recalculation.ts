import ExcelJS from "exceljs";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { addPricingSheet, addGuideSheet, buildMlSheetRow, SHOPEE_BANNER } from "../lib/pricing-sheet";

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
    for (let line = 4; line <= sheet.rowCount; line++) {
      const price = sheet.getRow(line).getCell("O");
      if (price.type === ExcelJS.ValueType.Formula) {
        assert.equal(typeof price.result, "number", `Missing price cache ${sheet.name}:${line}`);
        price.value = price.result as number;
      }
    }
  }
  const guide = workbook.getWorksheet("Como preencher");
  if (guide) workbook.removeWorksheet(guide.id);
  addGuideSheet(workbook);
  workbook.calcProperties.fullCalcOnLoad = true;
  await workbook.xlsx.writeFile(join(input, "corrigida.xlsx"));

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
  for (const s of dataSheets) for (let r = 4; r <= s.rowCount; r++) s.getRow(r).getCell("O").value = Number(s.getRow(r).getCell("O").value) + 5;
  await workbook.xlsx.writeFile(join(input, "preco.xlsx"));
  for (const s of dataSheets) for (let r = 4; r <= s.rowCount; r++) s.getRow(r).getCell("E").value = Number(s.getRow(r).getCell("E").value) + 5;
  await workbook.xlsx.writeFile(join(input, "custo.xlsx"));
  const profile = join(directory, "lo-profile");
  mkdirSync(join(profile, "user"), { recursive: true });
  writeFileSync(join(profile, "user", "registrymodifications.xcu"), '<oor:items xmlns:oor="http://openoffice.org/2001/registry"><item oor:path="/org.openoffice.Office.Calc/Formula/Load"><prop oor:name="OOXMLRecalcMode" oor:op="fuse"><value>0</value></prop></item></oor:items>');
  for (const file of ["corrigida", "baseline", "imposto", "margem", "preco", "custo"]) {
    execFileSync(process.env.LIBREOFFICE_BIN || "soffice", [`-env:UserInstallation=file://${profile}`, "--headless", "--convert-to", "xlsx", "--outdir", output, join(input, `${file}.xlsx`)], { timeout: 60000 });
  }
  const books = await Promise.all(["baseline", "imposto", "margem", "preco", "custo"].map(async file => {
    const book = new ExcelJS.Workbook(); await book.xlsx.readFile(join(output, `${file}.xlsx`)); return book;
  }));
  let checked = 0;
  const number = (sheet: ExcelJS.Worksheet, cell: string) => {
    const c = sheet.getCell(cell); const value = c.type === ExcelJS.ValueType.Formula ? c.result : c.value;
    assert.equal(typeof value, "number", `${sheet.name}:${cell} is not numeric (${JSON.stringify(value)})`);
    return value as number;
  };
  for (const sheet of dataSheets) {
    const [b, tax, margin, price, cost] = books.map(book => book.getWorksheet(sheet.name)!);
    for (let r = 4; r <= sheet.rowCount; r++) {
      const cell = (col: string) => `${col}${r}`;
      assert.equal(number(tax, cell("AJ")), 0.10);
      assert.equal(number(margin, cell("AM")), 0.20);
      assert.equal(number(tax, cell("O")), number(b, cell("O")));
      assert(number(tax, cell("P")) > number(b, cell("P")), `Tax did not increase ${sheet.name}:${r}`);
      assert(number(tax, cell("R")) < number(b, cell("R")), `Profit did not decrease ${sheet.name}:${r}`);
      assert(number(tax, cell("S")) < number(b, cell("S")), `Margin did not decrease ${sheet.name}:${r}`);
      assert.equal(number(margin, cell("O")), number(tax, cell("O")));
      assert.equal(number(margin, cell("R")), number(tax, cell("R")));
      assert(number(margin, cell("V")) > number(tax, cell("V")), `Suggestion did not increase ${sheet.name}:${r}`);
      assert(Math.abs(number(price, cell("O")) - number(margin, cell("O")) - 5) < 0.000001);
      assert(number(price, cell("P")) !== number(margin, cell("P")));
      assert(number(price, cell("R")) !== number(margin, cell("R")));
      assert.equal(number(cost, cell("O")), number(price, cell("O")));
      assert(Math.abs(number(cost, cell("R")) - number(price, cell("R")) + 5) < 0.000001, `Cost did not reduce profit ${sheet.name}:${r}`);
      assert(number(cost, cell("S")) < number(price, cell("S")), `Cost did not reduce margin ${sheet.name}:${r}`);
      checked++;
    }
  }
  console.log(`PASS: real LibreOffice recalculation checked ${checked} rows for tax, desired margin and manual price.`);
  console.log(`Corrected workbook: ${join(output, "corrigida.xlsx")}`);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
