import { NextResponse } from "next/server";
import { ensureImageAccess } from "@/lib/image-access";
import { gateProjectMutation } from "@/lib/client-gate";
import { prisma } from "@/lib/prisma";
import { ImageRevisionError, restoreImageRevision } from "@/lib/image-revisions";

export const dynamic = "force-dynamic";
export async function GET(request: Request, context: {params: Promise<{id:string}>}) {
  const {id} = await context.params;
  const access = await ensureImageAccess(id);
  if (access.error) return access.error;
  const slot = new URL(request.url).searchParams.get("slot") || "";
  const image = await prisma.productImage.findUnique({where:{productReviewId_slot:{productReviewId:id,slot}}});
  if (!image) return NextResponse.json({ok:false,error:"Imagem não encontrada."},{status:404});
  const revisions = await prisma.productImageRevision.findMany({where:{productImageId:image.id},orderBy:{createdAt:"desc"},take:100});
  return NextResponse.json({ok:true,revisions,currentUrl:image.publicUrl});
}
export async function POST(request: Request, context: {params: Promise<{id:string}>}) {
  const {id} = await context.params;
  const access = await ensureImageAccess(id);
  if (access.error) return access.error;
  const gate = await gateProjectMutation(access.product?.projectId);
  if (gate) return gate;
  const body = await request.json().catch(()=>({}));
  if (typeof body.slot !== "string" || typeof body.revisionId !== "string") return NextResponse.json({ok:false,error:"Informe a imagem e a versão."},{status:400});
  try { return NextResponse.json({ok:true,image:await restoreImageRevision({productId:id,slot:body.slot,revisionId:body.revisionId})}); }
  catch(error) { if(error instanceof ImageRevisionError) return NextResponse.json({ok:false,error:error.message},{status:error.status}); throw error; }
}
