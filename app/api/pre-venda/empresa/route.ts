import { getSessionUser, isCliente } from "@/lib/session";
import { cleanCnpj, validCnpj, readCompany } from "@/lib/meeting-tax";

export async function POST(request:Request) {
  const user = await getSessionUser();
  if (!user || isCliente(user)) return Response.json({ ok: false, error:"Acesso restrito."},{status:403});
  const body = await request.json().catch(()=>null);
  const id = cleanCnpj(typeof body?.cnpj === "string" ? body.cnpj : "");
  if (!validCnpj(id)) return Response.json({ ok: false, error:"Confira o CNPJ."},{status:400});
  for (const [source,base] of [["BrasilAPI","https://brasilapi.com.br/api/cnpj/v1/"],["CNPJ.ws","https://publica.cnpj.ws/cnpj/"]]) {
    try {
      const res = await fetch(base+id,{cache:"no-store",signal:AbortSignal.timeout(5000)});
      if (!res.ok) continue;
      const company = readCompany(id,await res.json(),source);
      if (company) return Response.json({company},{headers:{"Cache-Control":"no-store"}});
    } catch { /* Outra base pública pode estar disponível. */ }
  }
  return Response.json({ ok: false, error:"CNPJ sem retorno nas bases públicas. Confirme o regime com o cliente."},{status:502});
}
