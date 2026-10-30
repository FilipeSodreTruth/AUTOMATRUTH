import { assistantRoute, jsonBody } from "@/lib/assistant/http";
import * as store from "@/lib/assistant/store";
type Params = { params: Promise<{ id: string }> };
export const maxDuration = 180;
export const POST = (r: Request, p: Params) =>
  assistantRoute(r, true, async (c) => {
    const body = await jsonBody(r);
    return Response.json({
      message: await store.sendMessage(
        c,
        (await p.params).id,
        body.content,
        body.requestId,
      ),
    });
  });
