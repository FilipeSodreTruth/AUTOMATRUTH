import { ExternalLink, ImageOff } from "lucide-react";
import { Card } from "@/components/ui";
import { money } from "@/lib/utils";

export function RankingProductCard({ item, position }: { item: any; position: number }) {
  return (
    <Card className="overflow-hidden">
      <div className="aspect-square bg-slate-100 dark:bg-slate-800">
        {item.imageUrl || item.thumbnail ? <img src={item.imageUrl ?? item.thumbnail} alt="" className="h-full w-full object-contain" /> : <div className="flex h-full items-center justify-center"><ImageOff className="text-slate-400 dark:text-slate-500" /></div>}
      </div>
      <div className="p-4">
        <p className="mb-2 text-xs font-bold text-slate-500 dark:text-slate-400">#{position}</p>
        <h3 className="line-clamp-2 text-sm font-semibold">{item.title ?? item.name ?? "Produto sem titulo"}</h3>
        <p className="mt-2 text-sm font-medium">{money(Number(item.price))}</p>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{item.categoryName ?? item.category_id ?? "-"} · {item.brand ?? "-"}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button className="rounded-md bg-slate-900 px-3 py-2 text-xs font-medium text-white">Usar como referencia</button>
          {item.permalink && <a className="inline-flex items-center gap-1 rounded-md border px-3 py-2 text-xs font-medium" href={item.permalink} target="_blank"><ExternalLink size={14} /> Ver detalhes</a>}
        </div>
      </div>
    </Card>
  );
}
