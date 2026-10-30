import { assistantRoute, boundedFormData } from "@/lib/assistant/http";
import { parseAssistantSpreadsheet } from "@/lib/assistant/spreadsheet";
import { AssistantHttpError } from "@/lib/assistant/http";
export const POST = (r: Request) =>
  assistantRoute(r, true, async () => {
    const data = await boundedFormData(r),
      file = data.get("file");
    if (!file || typeof file === "string" || file.size > 5 * 1024 * 1024)
      throw new AssistantHttpError(
        400,
        "Envie um arquivo CSV ou XLSX de até 5 MB.",
      );
    try {
      return Response.json(
        await parseAssistantSpreadsheet(
          Buffer.from(await file.arrayBuffer()),
          file.name,
        ),
      );
    } catch {
      throw new AssistantHttpError(
        400,
        "Planilha inválida ou acima dos limites.",
      );
    }
  });
