export type UiSellerReputation = "verde" | "amarelo" | "laranja_vermelho";
export type MlApiReputation = "green" | "yellow" | "orange";

export const ML_STANDARD_LOGISTICS = { mode: "me2", logisticType: "drop_off" } as const;
export const ML_NEUTRAL_SELLER_CONTEXT = { sellerStatus: "normal", sellerType: "normal" } as const;

export function parseUiSellerReputation(value: unknown): UiSellerReputation {
  const text = String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (text.includes("amarel")) return "amarelo";
  if (text.includes("laranja") || text.includes("vermelh")) return "laranja_vermelho";
  return "verde";
}

export function toMlApiReputation(value: UiSellerReputation): MlApiReputation {
  return value === "amarelo" ? "yellow" : value === "laranja_vermelho" ? "orange" : "green";
}
