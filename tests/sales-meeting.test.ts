import { expect, test } from "vitest";
import { compareAt, emptyScenario, mlSearch, priceInReais, readOffers } from "@/lib/sales-meeting";

const scenario = {...emptyScenario, price:"150", cost:"100", commission:"14", tax:"12", freight:"5", ads:"2", fee:"2", other:"1"};

test("compara com os custos do cliente sem mudar o preço de venda", () => {
  const own = compareAt(scenario)!;
  expect(own.contribution).toBe(0);
  expect(own.parts.reduce((sum,item) => sum+item.amount,0)).toBe(150);
  expect(own.floor).toBe(150);
  expect(own.target).toBe(174.2);
  expect(compareAt(scenario,"140,00")?.contribution).toBe(-7.2);
  expect(compareAt(scenario,"174,20")!.margin).toBeGreaterThanOrEqual(10);
  expect(compareAt(scenario,"174,19")!.margin).toBeLessThan(10);
  expect(scenario.price).toBe("150");
});
test("imposto e frete desconhecidos não viram zero", () => {
  expect(compareAt({...scenario,tax:""})).toBeNull();
  expect(compareAt({...scenario,freight:""})).toBeNull();
  expect(compareAt({...scenario,tax:"0",freight:"0"})?.contribution).toBe(23);
  expect(compareAt({...scenario,price:""},"150")?.contribution).toBe(0);
});
test("valida preço digitado ou colado", () => {
  expect(priceInReais("R$ 1.299,99")).toBe(1299.99);
  for (const value of ["","0","-1","15.123","1e5","12,3,4"]) expect(priceInReais(value)).toBeNull();
});
test("busca envia apenas o texto do produto e trata o fragmento como texto", () => {
  expect(mlSearch(" Kit  #5 ")).toBe("https://lista.mercadolivre.com.br/Kit-%235");
  expect(mlSearch(" ")).toBe("");
});
test("anúncios duplicados, inválidos e links de fora do ML não entram", () => {
  const item = {title:"Item", price:129.9, permalink:"https://produto.mercadolivre.com.br/MLB-123"};
  expect(readOffers([null,item,item,{...item,price:0},{...item,permalink:"javascript:alert(1)"},{...item,permalink:"https://falsomercadolivre.com.br/"}]))
    .toEqual([{title:item.title,price:"129.90",url:item.permalink}]);
});
test("limite de compra conserva a margem até o último centavo", () => {
  const result = compareAt(scenario,"153,99")!;
  expect(result.maxCost).toBe(87.47);
  expect(compareAt({...scenario,cost:"87,47"},"153,99")!.margin).toBeGreaterThanOrEqual(10);
  expect(compareAt({...scenario,cost:"87,48"},"153,99")!.margin).toBeLessThan(10);
  expect(compareAt(scenario,"2")!.maxCost).toBeNull();
});
test("a busca de pré-venda mantém os centavos no preço e na contribuição", () => {
  const item = { title:"Anúncio", permalink:"https://www.mercadolivre.com.br/p/MLB123", price:149.99 };
  const [offer] = readOffers([item]);
  expect(compareAt(scenario,offer.price)?.contribution).toBe(-0.0072);
});
