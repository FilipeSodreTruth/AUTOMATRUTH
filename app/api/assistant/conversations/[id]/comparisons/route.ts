import { assistantRoute, jsonBody } from "@/lib/assistant/http";
import * as store from "@/lib/assistant/store";
type Params = { params: Promise<{ id: string }> };
export const POST = (r: Request, p: Params) =>
  assistantRoute(r, true, async (c) => {
    const body = await jsonBody(r);
    return Response.json({
      comparison: await store.createComparison(
        c,
        (await p.params).id,
        body.rows,
        body.requestId,
      ),
    });
  });
