import { Controller, Get, HttpException, Inject, Injectable, Module, type OnApplicationBootstrap, type OnApplicationShutdown } from "@nestjs/common";
import type { PgBoss } from "pg-boss";
import { createPrisma } from "@cockpit/db";
import { logger, type Deps } from "./deps.ts";
import { startScheduler } from "./scheduler.ts";

export const DEPS = Symbol("DEPS");

@Injectable()
export class SchedulerService implements OnApplicationBootstrap, OnApplicationShutdown {
  private boss: PgBoss | null = null;
  constructor(@Inject(DEPS) private readonly deps: Deps) {}

  async onApplicationBootstrap() {
    this.boss = await startScheduler(this.deps, process.env.DATABASE_URL ?? "");
  }

  async onApplicationShutdown() {
    await this.boss?.stop({ graceful: true, timeout: 20_000 });
    await this.deps.db.$disconnect();
  }
}

@Controller()
export class HealthController {
  constructor(@Inject(DEPS) private readonly deps: Deps) {}

  /** Vivacité : le process répond. */
  @Get("health")
  health() {
    return { status: "ok" };
  }

  /** Prêt : la base répond. */
  @Get("ready")
  async ready() {
    try {
      await this.deps.db.$queryRaw`SELECT 1`;
      return { status: "ready" };
    } catch {
      throw new HttpException({ status: "db_unreachable" }, 503);
    }
  }
}

@Module({
  controllers: [HealthController],
  providers: [{ provide: DEPS, useFactory: (): Deps => ({ db: createPrisma(), log: logger, now: () => new Date() }) }, SchedulerService],
})
export class AppModule {}
