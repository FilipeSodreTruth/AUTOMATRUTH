import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function POST(request: Request) {
  const payload = await request.json();
  const setting = await prisma.setting.upsert({
    where: { id: "default" },
    create: { id: "default", ...payload },
    update: payload
  });
  return NextResponse.json({ ok: true, setting });
}
