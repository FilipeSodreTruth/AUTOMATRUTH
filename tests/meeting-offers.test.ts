import { expect, test } from "vitest";
import { readOffers } from "@/lib/sales-meeting";
import { rankOffers } from "@/lib/meeting-offers";
import { newMeeting, readMeeting } from "@/lib/meeting-project";

const offer = (title: string) => ({ title, price: "29.90" });
test("a baby look infantil avulsa vem antes do kit, outra idade ou tecido", () => {
  const name = "Camiseta infantil feminina baby look viscolycra";
  const similar = "Baby Look Feminina Infantil Viscolycra";
  const ranked = rankOffers(name, [
    offer("Kit 5 " + name),
    offer("Camiseta adulta feminina baby look viscolycra"),
    offer("Baby Look Infantil Algodão"),
    offer("2 Blusas Baby Look Infantil"),
    offer(similar)
  ]);
  expect(ranked.filter((o) => o.similar).map((o) => o.card.title)).toEqual([similar]);
  expect(ranked[0].card.title).toBe(similar);
  expect(ranked.filter((o) => o.kit)).toHaveLength(2);
  expect(ranked).toHaveLength(5);
});
test("respeita quantidade, medidas e o nome abreviado de planilha", () => {
  const kit = rankOffers("Kit 2 frascos 100ml", [
    offer("Kit 3 frascos 100ml"),
    offer("Kit 2 frascos 200ml"),
    offer("Kit 2 frascos 100 ml")
  ]);
  expect(kit.filter((o) => o.similar).map((o) => o.card.title)).toEqual(["Kit 2 frascos 100 ml"]);
  expect(
    rankOffers("BABY LOOK VISCOLYCRA 10-12-14", [offer("Baby Look Feminina Infantil Viscolycra")])[0].similar
  ).toBe(true);
});
test("preserva a foto ao salvar e ignora origens de imagem fora do ML", () => {
  const card = {
    title: "Baby Look",
    price: 29.9,
    permalink: "https://produto.mercadolivre.com.br/MLB-123",
    thumbnail: "https://http2.mlstatic.com/D_Q_NP_123.webp"
  };
  const data = newMeeting();
  data.products[0].offers = readOffers([card]);
  expect(readMeeting(JSON.stringify(data)).products[0].offers[0].thumbnail).toBe(card.thumbnail);
  for (const thumbnail of [
    "https://mlstatic.com.outro.com/foto.jpg",
    "javascript:x",
    "http://http2.mlstatic.com/foto.jpg"
  ]) {
    expect(readOffers([{ ...card, thumbnail }])[0].thumbnail).toBeUndefined();
  }
});

test("separa conjunto, cotton e títulos sem confirmação da idade ou do tecido", () => {
  const name = "Camiseta infantil feminina baby look viscolycra";
  const ranked = rankOffers(name, [
    offer("Camiseta Infantil Menina Baby Look Básica Cotton Malwee Kids"),
    offer("Camiseta Básica Baby Look Feminina Lisa Casual"),
    offer("Camiseta Baby Look Feminina Branca Gola V Basica Manga Curta"),
    offer("Conjunto Infantil Menina Verão Baby Look Babado E Short Saia"),
    offer("Camiseta Infantil Feminina Baby Look"),
    offer("Baby Look Feminina Infantil Viscolycra")
  ]);
  expect(ranked.filter((o) => o.similar).map((o) => o.card.title)).toEqual([
    "Baby Look Feminina Infantil Viscolycra"
  ]);
  expect(ranked.filter((o) => o.kit)).toHaveLength(1);
  expect(ranked.filter((o) => o.label === "Faixa etária a conferir")).toHaveLength(2);
  expect(ranked.find((o) => o.card.title.includes("Cotton"))?.label).toBe("Outro tecido");
  expect(ranked.find((o) => o.card.title === "Camiseta Infantil Feminina Baby Look")?.label).toBe(
    "Tecido a conferir"
  );
});
