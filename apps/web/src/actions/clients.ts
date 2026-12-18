"use server";
import { z } from "zod";
import { clientSchema, idSchema, subscriptionSchema } from "@cockpit/core";
import { defineAction, UserError } from "@/lib/action";
import { db } from "@/lib/db";

const clean = <T extends Record<string, unknown>>(o: T) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === undefined ? null : v])) as T;

export const createClient = defineAction({ name: "client.create", schema: clientSchema }, async (input, ctx) => {
  if (input.siren && (await db.client.findUnique({ where: { siren: input.siren } }))) throw new UserError("Un client avec ce SIREN existe déjà.");
  const c = await db.client.create({ data: clean(input), select: { id: true } });
  ctx.audit = { targetType: "client", targetId: c.id, after: input };
  return c;
});

export const updateClient = defineAction({ name: "client.update", schema: clientSchema.extend({ id: idSchema }) }, async ({ id, ...input }, ctx) => {
  const before = await db.client.findUniqueOrThrow({ where: { id } });
  await db.client.update({ where: { id }, data: clean(input) });
  ctx.audit = { targetType: "client", targetId: id, before, after: input };
  return { id };
});

export const upsertSubscription = defineAction({ name: "client.subscription", schema: subscriptionSchema.extend({ clientId: idSchema }) }, async ({ clientId, ...s }, ctx) => {
  const before = await db.subscription.findUnique({ where: { clientId } });
  const data = { ...s, contractSignedAt: s.contractSignedAt ?? null };
  await db.subscription.upsert({ where: { clientId }, create: { clientId, ...data }, update: data });
  ctx.audit = { targetType: "client", targetId: clientId, before, after: data };
  return { clientId };
});

export const setClientStatus = defineAction({ name: "client.status", schema: z.object({ id: idSchema, status: clientSchema.shape.status }) }, async ({ id, status }, ctx) => {
  const before = await db.client.findUniqueOrThrow({ where: { id }, select: { status: true } });
  await db.client.update({ where: { id }, data: { status } });
  ctx.audit = { targetType: "client", targetId: id, before, after: { status } };
  return { id };
});
