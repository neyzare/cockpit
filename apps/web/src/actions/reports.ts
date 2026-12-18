"use server";
import { z } from "zod";
import { idSchema } from "@cockpit/core";
import { computeMonthlyReport, monthRange } from "@cockpit/db";
import { defineAction } from "@/lib/action";
import { db } from "@/lib/db";
import { resend } from "@/lib/providers";
import { renderReportPdf } from "@/lib/report-pdf";
import { getSetting } from "@/lib/settings";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const sendMonthlyReport = defineAction(
  { name: "report.send", schema: z.object({ clientId: idSchema, month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) }) },
  async ({ clientId, month }, ctx) => {
    const client = await db.client.findUniqueOrThrow({ where: { id: clientId }, select: { contactEmail: true, contactFirstName: true } });
    const [summary, brand, mailer] = await Promise.all([computeMonthlyReport(db, clientId, month), getSetting("brand"), resend()]);
    const pdf = await renderReportPdf(summary, brand);
    const uptime = summary.sites.map((s) => `${esc(s.name)} : ${s.uptimePct ?? "-"} % de disponibilité`).join("<br>");
    await mailer.send({
      to: [client.contactEmail],
      subject: `Rapport de maintenance ${month} - ${summary.client}`,
      html: `<p>Bonjour ${esc(client.contactFirstName)},</p><p>Voici le rapport de maintenance de votre site pour ${month}.</p><p>${uptime}</p><p>Le détail est en pièce jointe.</p><p>${esc(brand.name)}</p>`,
      attachments: [{ filename: `rapport-${month}.pdf`, content: Buffer.from(pdf).toString("base64") }],
    });
    const monthDate = monthRange(month).from;
    await db.monthlyReport.upsert({
      where: { clientId_month: { clientId, month: monthDate } },
      create: { clientId, month: monthDate, summary: summary as object, sentAt: new Date(), sentTo: client.contactEmail },
      update: { summary: summary as object, sentAt: new Date(), sentTo: client.contactEmail },
    });
    ctx.audit = { targetType: "client", targetId: clientId, after: { month, to: client.contactEmail } };
    return { sent: true };
  },
);
