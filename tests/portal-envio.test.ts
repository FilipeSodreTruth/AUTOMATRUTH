import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { ClientProductNotes } from "@/app/portal/ClientReview";
import { PriceResponse } from "@/app/portal/PriceResponse";
import type { ReviewApi } from "@/app/portal/Review";

afterEach(() => vi.unstubAllGlobals());

it("diferencia os rascunhos de cadastro do pedido de preço já enviado", () => {
  vi.stubGlobal("React", React);
  const api: ReviewApi = {
    busy: false, error: "", act: async () => true,
    review: { role:"cliente", phase:"aprovado", projectId:"p", total:1, finalized:1,
      notes:["foto","descricao"].map(target => ({ id:target, productId:"a", origin:"cliente", target,
        createdAt:"2026-12-25T12:00:00Z", author:"Cliente", text:"Rever", photoUrl:null, resolved:false })) }
  };
  const product = () => renderToStaticMarkup(createElement(ClientProductNotes, { api, productId:"a", photo:0, openList:vi.fn() }));
  expect(product()).toContain("2 ajustes de cadastro ainda não enviados");
  api.review.notes.pop();
  expect(product()).toContain("1 ajuste de cadastro ainda não enviado");
  api.review.phase = "cliente_ajustes";
  expect(product()).not.toContain("ainda não enviado");
  expect(product()).toContain("Ajustes de cadastro enviados à equipe");

  const rows = [{market:"shopee", type:"", approved:true, price:96.93,
    review:{version:"v",decision:"changes" as const,comment:"Rever preço"}}];
  const price = (pending: boolean) => renderToStaticMarkup(createElement(PriceResponse, {
    productId:"a", rows, save:vi.fn(), onReviewDrafts:pending ? vi.fn() : undefined
  }));
  expect(price(true)).toContain("Pedido de ajuste de preço enviado à equipe");
  expect(price(true)).toContain("Conferir rascunhos do cadastro");
  expect(price(false)).not.toContain("Conferir rascunhos do cadastro");
});
