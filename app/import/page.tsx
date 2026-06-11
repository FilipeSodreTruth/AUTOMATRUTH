import { AppShell } from "@/components/AppShell";
import { SpreadsheetImportForm } from "@/components/SpreadsheetImportForm";

export default function ImportPage() {
  return (
    <AppShell>
      <div className="mb-6">
        <h1 className="text-2xl font-bold">Importar planilha</h1>
        <p className="mt-1 text-sm text-slate-600">Cole os dados da planilha para buscar candidatos no Mercado Livre e criar a fila de revisao.</p>
      </div>
      <SpreadsheetImportForm />
    </AppShell>
  );
}
