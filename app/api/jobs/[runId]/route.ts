import { getJobState } from "@/lib/store";
export const dynamic = "force-dynamic";
export async function GET(_request: Request, { params }: { params: Promise<{ runId: string }> }) {
  const { runId } = await params;
  const state = await getJobState(runId);
  return Response.json({ state }, { status: state ? 200 : 404, headers: { "Cache-Control": "no-store" } });
}
