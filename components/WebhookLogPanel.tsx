import { WebhookLog } from "@prisma/client";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { Card } from "@/components/ui";
import { fromJsonString } from "@/lib/json";
import { shortDate } from "@/lib/utils";

export function WebhookLogPanel({ logs }: { logs: WebhookLog[] }) {
  return (
    <Card className="p-5">
      <h2 className="mb-4 text-base font-semibold">Auditoria de webhooks</h2>
      <div className="space-y-3">
        {logs.map((log) => {
          const payload = fromJsonString<Record<string, any>>(log.payload, {});
          const response = fromJsonString<Record<string, any>>(log.response, {});
          const summary = summarizeWebhook(log, payload, response);
          return (
            <details key={log.id} className="rounded-card border border-[color:var(--line)] bg-[color:var(--panel)] p-3">
              <summary className="cursor-pointer list-none">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  {summary.ok ? <CheckCircle2 size={16} className="text-[color:var(--ok)]" /> : <AlertCircle size={16} className="text-[color:var(--danger)]" />}
                  <span className="font-semibold text-[color:var(--ink)]">{log.type}</span>
                  <span className="text-[color:var(--muted)]">{log.direction}</span>
                  <span className={summary.ok ? "rounded-full bg-[color:color-mix(in_srgb,var(--ok)_12%,transparent)] px-2 py-0.5 text-xs font-semibold text-[color:var(--ok)]" : "rounded-full bg-[color:color-mix(in_srgb,var(--danger)_12%,transparent)] px-2 py-0.5 text-xs font-semibold text-[color:var(--danger)]"}>{summary.status}</span>
                  <span className="ml-auto text-xs text-[color:var(--muted)]">{shortDate(log.createdAt)}</span>
                </div>
                {summary.items.length > 0 && (
                  <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    {summary.items.map((item) => (
                      <div key={item.label} className="rounded-card bg-[color:var(--panel-inset)] px-3 py-2">
                        <p className="text-xs font-semibold uppercase text-[color:var(--muted)]">{item.label}</p>
                        <p className="mt-1 text-sm font-semibold text-[color:var(--ink)]">{item.value}</p>
                      </div>
                    ))}
                  </div>
                )}
              </summary>
              <pre className="mt-3 max-h-56 overflow-auto rounded p-3 text-xs" style={{ background: "var(--sidebar-bg)", color: "var(--sidebar-text)" }}>{JSON.stringify({ url: log.url, payload, response, error: log.error }, null, 2)}</pre>
            </details>
          );
        })}
        {logs.length === 0 && <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhum webhook registrado para este produto.</p>}
      </div>
    </Card>
  );
}

function summarizeWebhook(log: WebhookLog, payload: Record<string, any>, response: Record<string, any>) {
  const errors = Array.isArray(response.errors) ? response.errors : [];
  const ok = log.status === "success" && errors.length === 0;
  if (log.type === "ml_lookup" || log.type === "ml_lookup_manual_link") {
    const requests = payload.requests ?? {};
    return {
      ok,
      status: errors.length ? `${errors.length} erro${errors.length === 1 ? "" : "s"}` : log.status,
      items: [
        { label: "Rota", value: payload.route ?? "-" },
        { label: "Chamadas", value: Object.values(requests).filter(Boolean).length },
        { label: "GTIN", value: resultCount(response.productByGtin) },
        { label: "Nome", value: resultCount(response.productByName) },
        { label: "Produto link", value: response.productByLink?.id ?? statusFromError(response.productByLink) },
        { label: "Item link", value: response.itemByLink?.id ?? statusFromError(response.itemByLink) },
        { label: "Descricao", value: descriptionStatus(response.itemDescriptionByLink) }
      ]
    };
  }
  return {
    ok,
    status: log.status,
    items: [
      { label: "HTTP", value: log.statusCode ?? "-" },
      { label: "URL", value: log.url ? "Configurada" : "-" }
    ]
  };
}

function resultCount(value: any) {
  if (Array.isArray(value?.results)) return `${value.results.length} resultado${value.results.length === 1 ? "" : "s"}`;
  return statusFromError(value);
}

function statusFromError(value: any) {
  if (value?.error) return "Erro";
  if (value && Object.keys(value).length > 0) return "Recebido";
  return "-";
}

function descriptionStatus(value: any) {
  if (value?.error) return "Erro";
  const text = String(value?.plain_text ?? value?.text ?? "");
  if (text.trim()) return `${text.trim().length} caracteres`;
  return "-";
}
