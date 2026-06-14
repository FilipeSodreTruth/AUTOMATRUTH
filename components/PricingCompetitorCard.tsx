import { ExternalLink, ImageOff } from "lucide-react";
import { Card } from "@/components/ui";
import { money } from "@/lib/utils";

export function PricingCompetitorCard({ item }: { item: any }) {
  return (
    <Card className="grid gap-4 p-4 sm:grid-cols-[96px_1fr]">
      <div className="flex aspect-square items-center justify-center rounded-md bg-slate-100 dark:bg-slate-800">
        {item.imageUrl || item.thumbnail ? <img src={item.imageUrl ?? item.thumbnail} alt="" className="h-full w-full object-contain" /> : <ImageOff className="text-slate-400 dark:text-slate-500" />}
      </div>
      <div>
        <h3 className="font-semibold">{item.title ?? "Concorrente sem titulo"}</h3>
        <p className="mt-1 text-sm font-medium">{money(Number(item.price))}</p>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Similaridade: {item.similarity ?? item.similaridade ?? "-"} · {item.freeShipping || item.freteGratis ? "Frete gratis" : "Frete nao informado"} · {item.officialStore || item.lojaOficial ? "Loja oficial" : "Loja comum"}</p>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{item.note ?? item.observacao ?? "Sem observacao de compatibilidade."}</p>
        {item.permalink && <a className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-blue-700 hover:underline" href={item.permalink} target="_blank"><ExternalLink size={14} /> Abrir anuncio</a>}
      </div>
    </Card>
  );
}
