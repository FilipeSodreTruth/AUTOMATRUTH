import { getSessionUser, isCliente } from "@/lib/session";
import { getMlConnectionStatus } from "@/lib/meli-client";
import { quoteOfficialMlScenario, type OfficialMlScenarioQuote } from "@/lib/ml-official-pricing-quote";

// A pré-venda simula produtos novos, com postagem em agência no Brasil.
// O desconto "mandatory" também aparece abaixo de R$ 79, mesmo no envio
// padrão subsidiado. Ele sozinho não obriga o vendedor a oferecer frete grátis.
// https://vendedores.mercadolivre.com.br/nota/como-os-envios-do-mercado-livre-funcionam
function requiresFree(q:OfficialMlScenarioQuote | null, price:number) {
  if (!q) return false;
  return (q.explicitMandatoryFreeShipping ?? q.mandatoryFreeShipping) ||
    (price >= 79 && q.shippingDiscountType === "mandatory" && !q.freeShippingByMeli);
}

function formatQuote(q:OfficialMlScenarioQuote | null, free:boolean, required:boolean) {
  if (!q) return null;
  const {saleFeeAmount,percentageFee,fixedFeeAmount,shippingCostAmount} = q;
  if (![saleFeeAmount,percentageFee,fixedFeeAmount,shippingCostAmount].every(n=>n != null && Number.isFinite(n) && n>=0)) return null;
  return {total:saleFeeAmount,commission:percentageFee,fee:fixedFeeAmount,freight:shippingCostAmount,
    free,required,byMeli:!free && !!q.freeShippingByMeli,weight:q.billableWeightG,source:q.quoteSource};
}

export async function POST(request:Request) {
  const user = await getSessionUser();
  if (!user || isCliente(user)) return Response.json({ ok: false, error:"Acesso restrito."},{status:403});
  const body = await request.json().catch(()=>null);
  const {categoryId,listingTypeId,price,weightG,heightCm,widthCm,lengthCm} = body ?? {};
  if (typeof categoryId !== "string" || !/^MLB\d{1,12}$/.test(categoryId) ||
      !["gold_special","gold_pro"].includes(listingTypeId) ||
      !Number.isFinite(price) || price < 0.01 || price > 999999999 ||
      ![weightG,heightCm,widthCm,lengthCm].every(n => Number.isSafeInteger(n) && n > 0 && n <= 100000)) {
    return Response.json({ ok: false, error:"Confira preço, categoria e embalagem."},{status:400});
  }
  try {
    const account = await getMlConnectionStatus();
    if (!account.connected) return Response.json({ ok: false, error:"Conecte a conta da Truth ao ML em Configurações."},{status:409});
    const referenceUserId = process.env.ML_QUOTE_USER_ID?.trim() || account.mlUserId;
    if (!referenceUserId || !/^\d+$/.test(referenceUserId)) return Response.json({ ok: false, error:"Conta de referência do ML indisponível."},{status:409});
    const input = {categoryId,listingTypeId,price,referenceUserId,dimensions:{weightG,heightCm,widthCm,lengthCm},
      sellerReputation:"verde" as const,buyerFreeShipping:body.free === true};
    const get = (buyerFreeShipping:boolean) => quoteOfficialMlScenario({...input,buyerFreeShipping}).catch(()=>null);
    if (body.compareShipping === true) {
      const [standardQuote, freeQuote] = await Promise.all([get(false),get(true)]);
      const required = requiresFree(standardQuote,price) || requiresFree(freeQuote,price);
      const standard = required ? null : formatQuote(standardQuote,false,false);
      const free = formatQuote(freeQuote,true,required);
      if (standard || free) return Response.json({standard,free});
    } else {
      const first = await get(input.buyerFreeShipping);
      const required = requiresFree(first,price);
      const effective = required && !input.buyerFreeShipping ? await get(true) : first;
      const quote = formatQuote(effective,required || input.buyerFreeShipping,required);
      if (quote) return Response.json({quote});
    }
  } catch { /* Sem expor token, conta ou corpo da resposta. */ }
  return Response.json({ ok: false, error:"Cotação incompleta. Confira categoria e embalagem ou tente novamente."},{status:502});
}
