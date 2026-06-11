"use client";

import { useEffect, useMemo, useState } from "react";
import { MercadoLivreCandidate } from "@prisma/client";
import { CheckCircle2, Eye, FileText, Info, XCircle } from "lucide-react";
import { Button } from "@/components/ui";
import { fromJsonString } from "@/lib/json";

export function DecisionModal({
  open,
  productId,
  candidateId,
  candidate,
  decision,
  onClose
}: {
  open: boolean;
  productId: string;
  candidateId?: string;
  candidate?: MercadoLivreCandidate;
  decision: string;
  onClose: () => void;
}) {
  const [useTechnicalMl, setUseTechnicalMl] = useState(defaultTechnicalUse(decision));
  const [useQuestionsMl, setUseQuestionsMl] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const attrs = useMemo(() => fromJsonString<any[]>(candidate?.attributes, []), [candidate?.attributes]);
  const rawData = useMemo(() => fromJsonString<Record<string, any>>(candidate?.rawData, {}), [candidate?.rawData]);
  const questions = useMemo(() => extractQuestions(rawData), [rawData]);
  const visibleAttrs = useTechnicalMl === "sim" ? attrs : useTechnicalMl === "parcial" ? attrs.slice(0, 8) : [];
  const config = decisionConfig(decision);

  useEffect(() => {
    setUseTechnicalMl(defaultTechnicalUse(decision));
    setUseQuestionsMl(false);
    setMessage("");
  }, [decision, candidateId]);

  if (!open) return null;

  async function submit() {
    setLoading(true);
    setMessage("Salvando decisao...");
    const decisionResponse = await fetch(`/api/n8n/products/${productId}/decision`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ candidateId, decision, useTechnicalMl, useQuestionsMl })
    });
    const decisionResult = await decisionResponse.json();

    setMessage(decisionResult.nextProductId ? "Decisao salva. Abrindo proximo produto..." : "Decisao salva. Fila finalizada.");
    window.location.href = decisionResult.nextProductId ? `/products/${decisionResult.nextProductId}` : "/dashboard";
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4">
      <div className="max-h-[92vh] w-full max-w-3xl overflow-auto rounded-lg bg-white p-5 shadow-2xl">
        <div className="flex items-start gap-3">
          <div className={`mt-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md ${config.iconBg}`}>
            <config.icon size={19} className={config.iconColor} />
          </div>
          <div>
            <h3 className="text-lg font-semibold">{config.title}</h3>
            <p className="mt-1 text-sm leading-6 text-slate-600">{config.description}</p>
          </div>
        </div>

        <div className="mt-5 grid gap-4 lg:grid-cols-[1fr_1fr]">
          <section className="rounded-md border border-slate-200 p-4">
            <p className="text-sm font-semibold text-slate-900">Permissao para gerar descricao</p>
            <div className="mt-3 grid gap-2">
              {[
                ["sim", "Usar atributos tecnicos", "A IA pode tratar os atributos ML como ficha tecnica."],
                ["parcial", "Usar como contexto", "A IA usa os dados ML com cautela, sem assumir como verdade absoluta."],
                ["nao", "Nao usar atributos", "A IA prioriza planilha e ignora ficha tecnica do ML."]
              ].map(([value, label, description]) => (
                <button
                  key={value}
                  type="button"
                  className={`rounded-md border px-3 py-2 text-left text-sm transition ${useTechnicalMl === value ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 hover:bg-slate-50"}`}
                  onClick={() => setUseTechnicalMl(value)}
                >
                  <span className="font-semibold">{label}</span>
                  <span className={`mt-1 block text-xs ${useTechnicalMl === value ? "text-slate-200" : "text-slate-500"}`}>{description}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="rounded-md border border-slate-200 p-4">
            <p className="text-sm font-semibold text-slate-900">Perguntas reais do ML</p>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              {questions.length ? `${questions.length} pergunta(s) recebida(s).` : "Nenhuma pergunta foi recebida pelo fluxo atual."}
            </p>
            <label className={`mt-3 flex items-center gap-2 text-sm font-medium ${questions.length ? "text-slate-900" : "text-slate-400"}`}>
              <input type="checkbox" checked={useQuestionsMl} disabled={!questions.length} onChange={(event) => setUseQuestionsMl(event.target.checked)} />
              Permitir que perguntas influenciem a descricao
            </label>
            <div className="mt-3 max-h-28 overflow-auto rounded bg-slate-50 p-2 text-xs text-slate-600">
              {questions.length ? questions.slice(0, 4).map((item, index) => <p key={index} className="mb-1 last:mb-0">{item}</p>) : "Nada para usar nesta etapa."}
            </div>
          </section>
        </div>

        <section className="mt-4 rounded-md border border-slate-200 p-4">
          <div className="mb-3 flex items-center gap-2">
            <Info size={16} className="text-slate-500" />
            <p className="text-sm font-semibold text-slate-900">Atributos que entrarao na geracao</p>
          </div>
          {visibleAttrs.length ? (
            <div className="grid gap-2 sm:grid-cols-2">
              {visibleAttrs.slice(0, 12).map((attr, index) => (
                <div key={`${attr.id ?? attr.name ?? index}`} className="rounded-md bg-slate-50 px-3 py-2 text-sm">
                  <p className="text-xs font-semibold uppercase text-slate-500">{attr.name ?? attr.id ?? "Atributo"}</p>
                  <p className="mt-1 font-medium text-slate-900">{attr.value_name ?? attr.value ?? "-"}</p>
                </div>
              ))}
              {visibleAttrs.length > 12 && <p className="text-sm text-slate-500">+{visibleAttrs.length - 12} atributos adicionais autorizados.</p>}
            </div>
          ) : (
            <p className="rounded-md bg-slate-50 px-3 py-2 text-sm text-slate-600">Nenhum atributo tecnico do Mercado Livre sera usado na descricao.</p>
          )}
        </section>

        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button onClick={submit} disabled={loading}>{loading ? "Salvando..." : "Confirmar decisao"}</Button>
        </div>
        {message && <p className="mt-3 text-sm font-medium text-slate-600">{message}</p>}
      </div>
    </div>
  );
}

function defaultTechnicalUse(decision: string) {
  if (decision === "confirmed") return "sim";
  if (decision === "partial_reference") return "parcial";
  return "nao";
}

function decisionConfig(decision: string) {
  if (decision === "confirmed") {
    return {
      title: "Confirmar produto correto",
      description: "Use quando o candidato do Mercado Livre representa o mesmo produto da planilha. A ficha tecnica do ML fica liberada por padrao.",
      icon: CheckCircle2,
      iconBg: "bg-emerald-50",
      iconColor: "text-emerald-700"
    };
  }
  if (decision === "visual_reference") {
    return {
      title: "Usar apenas como apoio visual",
      description: "Use quando fotos e contexto visual ajudam, mas os atributos tecnicos do ML nao devem entrar como verdade na descricao.",
      icon: Eye,
      iconBg: "bg-blue-50",
      iconColor: "text-blue-700"
    };
  }
  if (decision === "partial_reference") {
    return {
      title: "Usar parcialmente",
      description: "Use quando o candidato parece relacionado, mas precisa cautela. A IA recebe alguns atributos como contexto, nao como ficha tecnica definitiva.",
      icon: FileText,
      iconBg: "bg-amber-50",
      iconColor: "text-amber-700"
    };
  }
  return {
    title: "Ignorar candidato",
    description: "Use quando o candidato nao deve influenciar descricao, ficha tecnica, fotos ou decisao operacional.",
    icon: XCircle,
    iconBg: "bg-red-50",
    iconColor: "text-red-700"
  };
}

function extractQuestions(rawData: Record<string, any>) {
  const possible = rawData.questions ?? rawData.perguntas ?? rawData.seller_questions ?? rawData.qna;
  if (!Array.isArray(possible)) return [];
  return possible
    .map((item) => {
      if (typeof item === "string") return item;
      return item?.text ?? item?.question ?? item?.body ?? "";
    })
    .filter(Boolean)
    .map(String);
}
