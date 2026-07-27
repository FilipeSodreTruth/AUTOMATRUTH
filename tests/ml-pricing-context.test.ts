import { describe, expect, it } from "vitest";
import {
  ML_NEUTRAL_SELLER_CONTEXT,
  ML_STANDARD_LOGISTICS,
  parseUiSellerReputation,
  toMlApiReputation
} from "@/lib/ml-pricing-context";

describe("contexto de cotacao ML", () => {
  it.each([
    ["Verde / sem reputação", "verde", "green"],
    ["Amarela", "amarelo", "yellow"],
    ["Laranja / Vermelha", "laranja_vermelho", "orange"]
  ])("normaliza %s", (raw, ui, api) => {
    const parsed = parseUiSellerReputation(raw);
    expect(parsed).toBe(ui);
    expect(toMlApiReputation(parsed)).toBe(api);
  });

  it("fixa contexto neutro e logistica sem opcao de UI", () => {
    expect(ML_STANDARD_LOGISTICS).toEqual({ mode: "me2", logisticType: "drop_off" });
    expect(ML_NEUTRAL_SELLER_CONTEXT).toEqual({ sellerStatus: "normal", sellerType: "normal" });
  });
});
