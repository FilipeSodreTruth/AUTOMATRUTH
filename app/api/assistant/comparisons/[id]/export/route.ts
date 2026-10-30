import { assistantRoute, jsonBody } from "@/lib/assistant/http";
import * as store from "@/lib/assistant/store";
import {
  comparisonCsv,
  type ComparisonResult,
} from "@/lib/assistant/comparison";
type Params = { params: Promise<{ id: string }> };
export const GET = (r: Request, p: Params) =>
  assistantRoute(r, false, async (c) => {
    const value = await store.getComparison(c, (await p.params).id);
    return new Response(
      comparisonCsv(value.results as unknown as ComparisonResult[]),
      {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="conferencia.csv"',
        },
      },
    );
  });
