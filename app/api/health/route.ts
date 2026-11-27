import { pingStore } from "@/lib/store";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    await pingStore();
    return Response.json({ ready: true });
  } catch {
    return Response.json({ ready: false }, { status: 503 });
  }
}
