import { assistantRoute, jsonBody } from "@/lib/assistant/http";
import * as store from "@/lib/assistant/store";
type Params = { params: Promise<{ id: string }> };
export const GET = (r: Request, p: Params) =>
  assistantRoute(r, false, async (c) =>
    Response.json(await store.getConversation(c, (await p.params).id)),
  );
export const DELETE = (r: Request, p: Params) =>
  assistantRoute(r, true, async (c) => {
    await store.deleteConversation(c, (await p.params).id);
    return Response.json({ ok: true });
  });
