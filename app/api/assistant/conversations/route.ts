import { assistantRoute, jsonBody } from "@/lib/assistant/http";
import * as store from "@/lib/assistant/store";
export const GET = (r: Request) =>
  assistantRoute(r, false, async (c) =>
    Response.json({ conversations: await store.listConversations(c) }),
  );
export const POST = (r: Request) =>
  assistantRoute(r, true, async (c) =>
    Response.json({ conversation: await store.createConversation(c) }),
  );
