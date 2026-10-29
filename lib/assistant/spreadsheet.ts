import ExcelJS from 'exceljs';
import {inflateRawSync} from 'node:zlib';
import {invalidIdentifier,type ComparisonInput} from './comparison';
export type AssistantSheet={name:string;headers:string[];rows:string[][];rowNumbers:number[];numericCells?:{row:number;column:number}[]};
export type SheetPreview={sheets:AssistantSheet[]};
const FILE_LIMIT=5*1024*1024,EXPANSION_LIMIT=20*1024*1024,ROW_LIMIT=2000,COLUMN_LIMIT=100;
function checkGrid(rows:string[][]){if(rows.length>ROW_LIMIT+1||rows.some(r=>r.length>COLUMN_LIMIT)||rows.reduce((n,r)=>n+r.filter(Boolean).length,0)>50000)throw Error('Limite de linhas ou colunas excedido.');}
// Inspect central directory before ExcelJS inflates anything; then bound every actual inflate.
function inspectZip(buffer:Buffer){
 let end=-1;for(let i=buffer.length-22;i>=Math.max(0,buffer.length-65557);i--)if(buffer.readUInt32LE(i)===0x06054b50){end=i;break;}
 if(end<0)throw Error('XLSX inválido.');
 const count=buffer.readUInt16LE(end+10);let cursor=buffer.readUInt32LE(end+16),total=0;
 if(count>1000)throw Error('Limite de arquivos XLSX excedido.');
 for(let i=0;i<count;i++){
  if(cursor+46>buffer.length||buffer.readUInt32LE(cursor)!==0x02014b50)throw Error('ZIP inválido.');
  const flags=buffer.readUInt16LE(cursor+8),method=buffer.readUInt16LE(cursor+10),packed=buffer.readUInt32LE(cursor+20),size=buffer.readUInt32LE(cursor+24),len=buffer.readUInt16LE(cursor+28),extra=buffer.readUInt16LE(cursor+30),comment=buffer.readUInt16LE(cursor+32),offset=buffer.readUInt32LE(cursor+42);
  const name=buffer.subarray(cursor+46,cursor+46+len).toString();
  if(/vbaProject|externalLinks|macros/i.test(name)||flags&1)throw Error('Macros e vínculos externos não são permitidos.');
  total+=size;if(total>EXPANSION_LIMIT)throw Error('Limite de expansão excedido.');
  if(offset+30>buffer.length||buffer.readUInt32LE(offset)!==0x04034b50)throw Error('ZIP inválido.');
  const start=offset+30+buffer.readUInt16LE(offset+26)+buffer.readUInt16LE(offset+28);if(start+packed>buffer.length)throw Error('ZIP inválido.');
  const data=buffer.subarray(start,start+packed);let unpacked:Buffer;
  try{unpacked=method===0?data:method===8?inflateRawSync(data,{maxOutputLength:Math.max(1,EXPANSION_LIMIT-(total-size))}):(()=>{throw Error('Compressão inválida.');})();}catch{throw Error('Limite de expansão excedido ou ZIP inválido.');}
  if(unpacked.length!==size)throw Error('ZIP com tamanho inválido.');cursor+=46+len+extra+comment;
 }
}
function csvRows(text:string):{rows:string[][];rowNumbers:number[]}{
 const first=text.split(/\r?\n/,1)[0];let quoted=false,commas=0,semis=0;
 for(let i=0;i<first.length;i++){if(first[i]==='"')quoted=!quoted;else if(!quoted){if(first[i]===',')commas++;if(first[i]===';')semis++;}}
 const delimiter=semis>commas?';':',';const rows:string[][]=[],rowNumbers:number[]=[];let physicalLine=1,rowStart=1,cells=0;let row:string[]=[],value='',inQuote=false,closed=false;
 for(let i=0;i<text.length;i++){const c=text[i];if(c==='\r'||(c==='\n'&&text[i-1]!=='\r'))physicalLine++;if(row.length>=COLUMN_LIMIT)throw Error('Limite de colunas excedido.');if(inQuote){if(c==='"'){if(text[i+1]==='"'){value+='"';i++;}else{inQuote=false;closed=true;}}else value+=c;continue;}
 if(c==='"'&&!value&&!closed){inQuote=true;continue;}if(c===delimiter){row.push(value);value='';closed=false;}else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(value);cells+=row.filter(Boolean).length;if(cells>50000)throw Error('Limite de células excedido.');rows.push(row);rowNumbers.push(rowStart);rowStart=physicalLine;row=[];value='';closed=false;if(rows.length>ROW_LIMIT+1)throw Error('Limite de linhas excedido.');}else{if(closed)throw Error('CSV inválido após aspas.');value+=c;}}
 if(inQuote)throw Error('CSV com aspas não fechadas.');if(value||row.length){row.push(value);rows.push(row);rowNumbers.push(rowStart);}checkGrid(rows);return {rows,rowNumbers};
}
export async function parseAssistantSpreadsheet(buffer:Buffer,filename:string):Promise<SheetPreview>{
 if(buffer.length>FILE_LIMIT)throw Error('Limite de arquivo excedido (5 MB).');
 if(/\.csv$/i.test(filename)){const {rows,rowNumbers}=csvRows(buffer.toString('utf8').replace(/^\ufeff/,''));return {sheets:[{name:'CSV',headers:rows[0]??[],rows:rows.slice(1),rowNumbers:rowNumbers.slice(1)}]};}
 if(!/\.xlsx$/i.test(filename))throw Error('Use somente CSV ou XLSX sem macros.');inspectZip(buffer);
 const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(buffer as any);const sheets:AssistantSheet[]=[];let totalRows=0,totalCells=0;
 workbook.eachSheet(sheet=>{const rows:string[][]=[],numbers:number[]=[],numericCells:{row:number;column:number}[]=[];totalRows+=Math.max(0,sheet.rowCount-1);if(totalRows>ROW_LIMIT)throw Error('Limite de linhas por arquivo excedido.');if(sheet.rowCount>ROW_LIMIT+1||sheet.columnCount>COLUMN_LIMIT)throw Error('Limite de linhas ou colunas excedido.');sheet.eachRow({includeEmpty:true},(row,n)=>{const values:string[]=[];for(let c=1;c<=sheet.columnCount;c++){const cell=row.getCell(c);if(cell.type===ExcelJS.ValueType.Formula)throw Error('Planilha contém fórmula; use valores estáticos.');if(cell.type===ExcelJS.ValueType.Hyperlink)throw Error('Vínculos não são permitidos.');const v=cell.value;if(v!==null){totalCells++;if(totalCells>50000)throw Error('Limite de células por arquivo excedido.');}if(typeof v==='number')numericCells.push({row:n,column:c-1});if(typeof v==='number'&&(!Number.isSafeInteger(v)||Math.abs(v)>=1e15))values.push(String(v)+'E+NUMERIC');else values.push(v===null?'':cell.text);}rows.push(values);numbers.push(n);});checkGrid(rows);sheets.push({name:sheet.name,headers:rows[0]??[],rows:rows.slice(1),rowNumbers:numbers.slice(1),numericCells});});return {sheets};
}
export function mapAssistantSheet(sheet:AssistantSheet,mapping:{sku?:number;gtin?:number;name?:number}):ComparisonInput[]{
 if(mapping.sku===undefined&&mapping.gtin===undefined)throw Error('Mapeie SKU ou GTIN.');
 for(const index of Object.values(mapping))if(index!==undefined&&(!Number.isInteger(index)||index<0||index>=sheet.headers.length))throw Error('Índice de coluna inválido.');
 if(sheet.numericCells?.some(cell=>cell.row>1&&(cell.column===mapping.sku||cell.column===mapping.gtin)))throw Error('Identificador numérico de XLSX exige revisão; converta a coluna para texto preservando zeros.');
 return sheet.rows.map((row,i)=>{const sku=mapping.sku===undefined?'':row[mapping.sku]??'',gtin=mapping.gtin===undefined?'':row[mapping.gtin]??'',name=mapping.name===undefined?'':row[mapping.name]??'';if(invalidIdentifier(sku)||invalidIdentifier(gtin)||/E\+NUMERIC$/.test(sku+gtin))throw Error(`Identificador suspeito na linha ${sheet.rowNumbers[i]}. Use texto sem fórmulas.`);return {row:sheet.rowNumbers[i]??i+2,sku,gtin,name};}).filter(r=>r.sku.trim()||r.gtin.trim()||r.name.trim());
}
