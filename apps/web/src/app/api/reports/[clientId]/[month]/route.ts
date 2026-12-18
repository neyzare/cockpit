import { idSchema } from "@cockpit/core";
import { computeMonthlyReport } from "@cockpit/db";
import { db } from "@/lib/db";
import { AuthError, requireUser } from "@/lib/dal/session";
import { renderReportPdf } from "@/lib/report-pdf";
import { getSetting } from "@/lib/settings";

export async function GET(_req: Request, { params }: { params: Promise<{ clientId: string; month: string }> }) {
  try {
    await requireUser();
  } catch (e) {
    return new Response(null, { status: e instanceof AuthError && e.code === "FORBIDDEN" ? 403 : 401 });
  }
  const { clientId, month } = await params;
  if (!idSchema.safeParse(clientId).success || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return new Response(null, { status: 400 });
  const exists = await db.client.findUnique({ where: { id: clientId }, select: { id: true } });
  if (!exists) return new Response(null, { status: 404 });
  const pdf = await renderReportPdf(await computeMonthlyReport(db, clientId, month), await getSetting("brand"));
  return new Response(new Uint8Array(pdf), {
    headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="rapport-${month}.pdf"`, "cache-control": "private, no-store" },
  });
}
