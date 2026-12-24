import { handleReview, reviewActor } from "@/lib/review";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return handleReview(id, await reviewActor(id), request);
}
