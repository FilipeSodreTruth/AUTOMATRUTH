import { assistantRoute } from '@/lib/assistant/http';
import { disconnectOfficialBling, getOfficialBlingStatus, startOfficialBlingConnection } from '@/lib/assistant/bling-mcp/auth';
export const runtime = 'nodejs';
export const GET = (request:Request) => assistantRoute(request,false,async context => Response.json(await getOfficialBlingStatus(context),{headers:{'cache-control':'no-store'}}));
export const POST = (request:Request) => assistantRoute(request,true,async context => Response.json(await startOfficialBlingConnection(context,new URL(request.url).origin),{headers:{'cache-control':'no-store'}}));
export const DELETE = (request:Request) => assistantRoute(request,true,async context => { await disconnectOfficialBling(context); return Response.json({disconnected:true},{headers:{'cache-control':'no-store'}}); });
