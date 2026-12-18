import { and, count, eq, gte, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db } from '../db/client.js';
import { cadenceSteps, leads, users } from '../db/schema.js';

export default async function reportRoutes(app: FastifyInstance) {
  app.addHook('preHandler', app.authenticate);
  app.addHook('preHandler', app.requireManager);

  /** Visão geral para o dono: funil, origem, corretores e saúde da cadência. */
  app.get('/reports/summary', async (req) => {
    const { days } = z.object({ days: z.coerce.number().int().min(1).max(365).default(30) }).parse(req.query);
    const since = new Date(Date.now() - days * 86_400_000);
    const recent = and(gte(leads.createdAt, since), sql`${leads.source} <> 'BASE_ANTIGA'`);

    const [byStage, bySource, byBroker, byTemperature, cadence] = await Promise.all([
      db.select({ stage: leads.stage, total: count() }).from(leads).where(recent).groupBy(leads.stage),
      db.select({ source: leads.source, total: count() }).from(leads).where(recent).groupBy(leads.source),
      db
        .select({
          brokerId: users.id,
          broker: users.name,
          total: count(),
          responded: sql<number>`count(${leads.lastInboundAt})::int`,
          closed: sql<number>`count(*) filter (where ${leads.stage} = 'NEGOCIO_FECHADO')::int`,
        })
        .from(leads)
        .innerJoin(users, eq(users.id, leads.brokerId))
        .where(recent)
        .groupBy(users.id, users.name),
      db.select({ temperature: leads.temperature, total: count() }).from(leads).where(recent).groupBy(leads.temperature),
      db
        .select({ status: cadenceSteps.status, total: count() })
        .from(cadenceSteps)
        .where(gte(cadenceSteps.createdAt, since))
        .groupBy(cadenceSteps.status),
    ]);

    return { periodDays: days, byStage, bySource, byBroker, byTemperature, cadence };
  });

  /**
   * Relatório por ORIGEM — inclui a Base Antiga do Imobzi (ao contrário do summary).
   * Agrupa pela origem real (campaign quando houver, senão a source), usando a
   * DATA DE CONVERSÃO (converted_at) e caindo para created_at quando vazia.
   * Base para a visualização "cores por origem".
   */
  app.get('/reports/by-origin', async (req) => {
    const { days } = z.object({ days: z.coerce.number().int().min(1).max(3650).default(365) }).parse(req.query);
    // String ISO (não Date): a comparação é contra uma expressão `coalesce(...)` crua,
    // e o Drizzle só converte Date quando o lado esquerdo é uma coluna. Passamos a data
    // como texto com cast explícito para não quebrar o postgres-js.
    const since = new Date(Date.now() - days * 86_400_000).toISOString();

    // Data efetiva = conversão (Imobzi) ou criação. Origem = campaign ?? source.
    const origin = sql<string>`coalesce(nullif(trim(${leads.campaign}), ''), ${leads.source}::text)`;
    const month = sql<string>`to_char(coalesce(${leads.convertedAt}, ${leads.createdAt}), 'YYYY-MM')`;
    const empreendimento = sql<string>`nullif(trim(${leads.interest}), '')`;
    const within = sql`coalesce(${leads.convertedAt}, ${leads.createdAt}) >= ${since}::timestamptz`;

    const [byOrigin, monthly, byEmpreendimento] = await Promise.all([
      db
        .select({
          origin,
          total: count(),
          withDeal: sql<number>`count(${leads.dealValue})::int`,
          value: sql<string>`coalesce(sum(${leads.dealValue}), 0)::bigint`,
          lastAt: sql<string | null>`max(coalesce(${leads.convertedAt}, ${leads.createdAt}))`,
        })
        .from(leads)
        .where(within)
        .groupBy(origin)
        .orderBy(sql`count(*) desc`),
      db
        .select({ month, origin, total: count() })
        .from(leads)
        .where(within)
        .groupBy(month, origin)
        .orderBy(month),
      db
        .select({ name: empreendimento, total: count(), value: sql<string>`coalesce(sum(${leads.dealValue}), 0)::bigint` })
        .from(leads)
        .where(and(within, sql`nullif(trim(${leads.interest}), '') is not null`))
        .groupBy(empreendimento)
        .orderBy(sql`count(*) desc`)
        .limit(20),
    ]);

    const origins = byOrigin.map((o) => ({ ...o, value: Number(o.value) }));
    const totals = {
      leads: origins.reduce((s, o) => s + o.total, 0),
      origins: origins.length,
      withDeal: origins.reduce((s, o) => s + o.withDeal, 0),
      totalValue: origins.reduce((s, o) => s + o.value, 0),
    };
    return {
      periodDays: days,
      totals,
      byOrigin: origins,
      monthly: monthly.map((m) => ({ ...m })),
      byEmpreendimento: byEmpreendimento.map((e) => ({ ...e, value: Number(e.value) })),
    };
  });
}
