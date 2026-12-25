import { beforeEach, expect, test, vi } from "vitest";
import { cleanCnpj, emptyFiscal, fiscalRate, fiscalShare, readCompany, revenue, simplesCommerce, suggestedMode, validCnpj } from "@/lib/meeting-tax";
import { compareAt,emptyScenario,suggestCategory } from "@/lib/sales-meeting";
import { POST as company } from "@/app/api/pre-venda/empresa/route";
import { POST as quote } from "@/app/api/pre-venda/cotacao/route";

const {user,official}=vi.hoisted(()=>({user:vi.fn(),official:vi.fn()}));
vi.mock("@/lib/session",()=>({getSessionUser:user,isCliente:(u:{role:string})=>u.role==="cliente"}));
vi.mock("@/lib/meli-client",()=>({getMlConnectionStatus:async()=>({connected:true,mlUserId:"123"})}));
vi.mock("@/lib/ml-official-pricing-quote",()=>({quoteOfficialMlScenario:official}));
beforeEach(()=>{vi.resetAllMocks();vi.unstubAllGlobals();user.mockResolvedValue({role:"operador"});});
const request=(body:unknown)=>new Request("http://localhost/",{method:"POST",body:JSON.stringify(body)});
const cnpj="00000000000191";
test("valida dígitos do CNPJ e filtra os dados públicos",()=>{
  expect(validCnpj(cleanCnpj("00.000.000/0001-91"))).toBe(true);
  expect(validCnpj("12ABC34501DE35")).toBe(true);
  expect(validCnpj("00000000000000")).toBe(false);
  expect(validCnpj("00000000000199")).toBe(false);
  const data=readCompany(cnpj,{cnpj,razao_social:"Banco",opcao_pelo_simples:false,socios:["x"],regime_tributario:[{ano:2024,forma_de_tributacao:"LUCRO REAL"}]},"BrasilAPI")!;
  expect(data).not.toHaveProperty("socios");
  expect(data.history).toContain("2024");
  expect(suggestedMode(data)).toBe("real");
  expect(suggestedMode({...data,history:""})).toBe("");
});
test("tenta outro serviço e distingue MEI do Simples comum",async()=>{
  vi.stubGlobal("fetch",vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValueOnce(Response.json({razao_social:"Loja",estabelecimento:{cnpj},simples:{mei:"Sim",simples:"Sim"}})));
  expect(suggestedMode((await (await company(request({cnpj}))).json()).company)).toBe("mei");
});
test("bloqueia cliente ou sessão ausente nas duas rotas",async()=>{
  for(const role of [null,{role:"cliente"}]) {
    user.mockResolvedValue(role);
    expect((await company(request({cnpj}))).status).toBe(403);
    expect((await quote(request({}))).status).toBe(403);
  }
});
test("receita brasileira e faixas do Anexo I",()=>{
  expect(revenue("600.000,00")).toBe(600000);
  expect(revenue("5000.50")).toBeNaN();
  for(const [i,limit] of [180000,360000,720000,1800000,3600000].entries()){
    expect(simplesCommerce(limit)?.band).toBe(i+1);
    expect(simplesCommerce(limit+0.01)?.band).toBe(i===4?undefined:i+2);
  }
  const fiscal={...emptyFiscal,mode:"simples",amount:"600000"};
  expect(fiscalRate(fiscal,"")).toBe("");
  expect(fiscalRate({...fiscal,confirmed:true},"")).toBe("7.19");
});
test("rateio, média histórica e presumido com crédito",()=>{
  const fiscal={...emptyFiscal,confirmed:true,mode:"mei",amount:"5000"};
  expect(fiscalRate(fiscal,"")).toBe("1.64");
  expect(fiscalRate({...fiscal,mode:"real",manual:"650"},"")).toBe("13.00");
  const tax=fiscalRate({...fiscal,mode:"presumido",amount:"500000"},"18");
  expect(tax).toBe("23.27");
  const s={...emptyScenario,price:"150",cost:"100",tax,commission:"14",freight:"0"};
  expect(compareAt(s,s.price,{icms:"18",credit:"18",quarter:500000})?.contribution).toBeCloseTo(12.0905,4);
  expect(compareAt(s,s.price,{icms:"18",credit:""})).toBeNull();
});
test("sugestão não escolhe entre dois departamentos com a mesma categoria",()=>{
  const items=["Chaleiras Elétricas","Cafeteiras","Cafeteiras"].map(categoryName=>({categoryName}));
  expect(suggestCategory("cafeteira elétrica",items)).toBeUndefined();
  expect(suggestCategory("cafeteira",items.slice(0,2))).toBe(items[1]);
});
test("valida parâmetros e usa a tarifa oficial da cotação de cada preço",async()=>{
  const params={categoryId:"MLB9188",listingTypeId:"gold_pro",price:169,weightG:500,heightCm:10,widthCm:15,lengthCm:20};
  expect((await quote(request({...params,weightG:0}))).status).toBe(400);
  official.mockResolvedValueOnce({mandatoryFreeShipping:true}).mockResolvedValueOnce({saleFeeAmount:27.04,percentageFee:16,fixedFeeAmount:0,shippingCostAmount:20.45});
  const row=(await (await quote(request(params))).json()).quote;
  expect(official.mock.calls[1][0].buyerFreeShipping).toBe(true);
  const s={...emptyScenario,price:"169",cost:"100",tax:"12"};
  expect(compareAt(s,s.price,{quotes:{169:row}})?.contribution).toBeCloseTo(169-100-20.28-27.04-20.45);
  expect(compareAt(s,"170",{quotes:{169:row}})).toBeNull();
});

test("na margem usa a fração do Simples antes de arredondar o percentual exibido",()=>{
  const f={...emptyFiscal,mode:"simples",confirmed:true,amount:"700000"};
  const s={...emptyScenario,tax:fiscalRate(f,""),commission:"0",freight:"0",cost:"10",price:"10000"};
  const other={...f,amount:"650000"};
  const row=compareAt({...s,tax:fiscalRate(other,"")},s.price,{share:fiscalShare(other)});
  expect(row?.parts[3].amount).toBeCloseTo(10000*(0.095-13860/650000),6);
});

const shippingParams = {categoryId:"MLB278112",listingTypeId:"gold_special",price:45,
  weightG:500,heightCm:10,widthCm:15,lengthCm:20,compareShipping:true};
const shippingResult = (free:boolean) => ({
  saleFeeAmount:6.3,percentageFee:14,fixedFeeAmount:0,shippingCostAmount:free ? 13.85 : 6.95,
  billableWeightG:500,buyerFreeShipping:free,freeShippingByMeli:!free,
  shippingDiscountType:"mandatory",mandatoryFreeShipping:true,explicitMandatoryFreeShipping:false
});
test("compara os dois custos sem confundir desconto obrigatório com frete grátis obrigatório",async()=>{
  official.mockImplementation(async input=>shippingResult(input.buyerFreeShipping));
  const {standard,free}=await (await quote(request(shippingParams))).json();
  expect(standard).toMatchObject({free:false,freight:6.95,byMeli:true});
  expect(free).toMatchObject({free:true,freight:13.85});
  const s={...emptyScenario,price:"45",cost:"16,50",tax:"6,04"};
  const marginFor=(row:typeof standard)=>compareAt(s,s.price,{quotes:{45:row}})?.contribution;
  expect(marginFor(standard)).toBeCloseTo(12.532);
  expect(marginFor(free)).toBeCloseTo(5.632);
});
test("respeita a exigência explícita mesmo abaixo de 79 e não oferece o frete pago",async()=>{
  official.mockImplementation(async input=>({...shippingResult(input.buyerFreeShipping),explicitMandatoryFreeShipping:true}));
  const result=await (await quote(request(shippingParams))).json();
  expect(result.standard).toBeNull();
  expect(result.free).toMatchObject({required:true,free:true});
});
test("a partir de 79 com desconto obrigatório usa só a cotação grátis para produto novo",async()=>{
  official.mockImplementation(async input=>({...shippingResult(input.buyerFreeShipping),freeShippingByMeli:false}));
  const result=await (await quote(request({...shippingParams,price:79}))).json();
  expect(result.standard).toBeNull();
  expect(result.free).toMatchObject({required:true,free:true});
});
test("uma cotação incompleta nunca herda o custo da outra modalidade",async()=>{
  official.mockImplementation(async input=>input.buyerFreeShipping ? shippingResult(true) : {shippingCostAmount:null});
  const result=await (await quote(request(shippingParams))).json();
  expect(result.standard).toBeNull();
  expect(result.free.freight).toBe(13.85);
  expect(result.free.required).toBe(false);
});
