"use client";

import { useState } from "react";
import { Setting } from "@prisma/client";
import { Panel } from "@/components/hud";
import { Button, Input } from "@/components/ui";

export function SettingsForm({ setting }: { setting: Setting }) {
  const [form, setForm] = useState({
    mlLookupWebhookUrl: setting.mlLookupWebhookUrl ?? "",
    decisionWebhookUrl: setting.decisionWebhookUrl ?? "",
    exportWebhookUrl: setting.exportWebhookUrl ?? "",
    pricingWebhookUrl: setting.pricingWebhookUrl ?? "",
    minTitleChars: setting.minTitleChars,
    maxTitleChars: setting.maxTitleChars,
    highScoreMin: setting.highScoreMin,
    mediumScoreMin: setting.mediumScoreMin,
    defaultExportTarget: setting.defaultExportTarget
  });
  const [saved, setSaved] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const payload = {
      ...form,
      minTitleChars: Number(form.minTitleChars),
      maxTitleChars: Number(form.maxTitleChars),
      highScoreMin: Number(form.highScoreMin),
      mediumScoreMin: Number(form.mediumScoreMin)
    };
    await fetch("/api/settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    setSaved(true);
  }

  function update(key: keyof typeof form, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  return (
    <Panel variant="flat" className="p-5">
      <form onSubmit={submit} className="grid gap-4">
        {[
          ["mlLookupWebhookUrl", "Webhook n8n lookup Mercado Livre"],
          ["decisionWebhookUrl", "Webhook de decisao"],
          ["exportWebhookUrl", "Webhook de exportacao"],
          ["pricingWebhookUrl", "Webhook de precificacao (fallback)"],
          ["defaultExportTarget", "Destino padrao de exportacao"]
        ].map(([key, label]) => (
          <label key={key} className="text-sm font-medium" style={{ color: "var(--ink)" }}>{label}
            <Input className="mt-2" value={String(form[key as keyof typeof form])} onChange={(event) => update(key as keyof typeof form, event.target.value)} />
          </label>
        ))}
        <div className="grid gap-4 sm:grid-cols-4">
          {[
            ["minTitleChars", "Titulo minimo"],
            ["maxTitleChars", "Titulo maximo"],
            ["highScoreMin", "Score alta"],
            ["mediumScoreMin", "Score media"]
          ].map(([key, label]) => (
            <label key={key} className="text-sm font-medium" style={{ color: "var(--ink)" }}>{label}
              <Input type="number" className="mt-2" value={String(form[key as keyof typeof form])} onChange={(event) => update(key as keyof typeof form, event.target.value)} />
            </label>
          ))}
        </div>
        <div className="flex items-center gap-3">
          <Button>Salvar configuracoes</Button>
          {saved && <span className="text-sm font-medium" style={{ color: "var(--ok)" }}>Configuracoes salvas.</span>}
        </div>
      </form>
    </Panel>
  );
}
