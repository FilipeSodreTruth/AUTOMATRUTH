import { assistantRoute, jsonBody } from "@/lib/assistant/http";
import * as store from "@/lib/assistant/store";
type Params = { params: Promise<{ id: string }> };
export const maxDuration = 70;
export const POST = (r: Request, p: Params) =>
  assistantRoute(r, true, async (c) =>
    Response.json({
      comparison: await store.stepComparison(c, (await p.params).id),
    }),
  );
