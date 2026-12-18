import { z } from "zod";
import { HttpClient, write, type DryRunOptions } from "../http.ts";

export interface CoolifyOptions extends DryRunOptions {
  baseUrl: string; // ex. https://coolify.tailnet.ts.net
  token: string;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

const appSchema = z.looseObject({
  uuid: z.string(),
  name: z.string(),
  fqdn: z.string().nullable().optional(),
  git_repository: z.string().nullable().optional(),
  git_branch: z.string().nullable().optional(),
  status: z.string().nullable().optional(),
  destination: z.looseObject({ server: z.looseObject({ uuid: z.string() }).optional() }).nullable().optional(),
});
const serverSchema = z.looseObject({ uuid: z.string(), name: z.string(), ip: z.string().nullable().optional() });
const deploymentSchema = z.looseObject({
  deployment_uuid: z.string(),
  status: z.string(),
  commit: z.string().nullable().optional(),
  created_at: z.string().nullable().optional(),
  updated_at: z.string().nullable().optional(),
});
const envSchema = z.looseObject({ uuid: z.string().optional(), key: z.string(), value: z.string().nullable().optional(), is_preview: z.boolean().optional() });

export type DeploymentStatus = "QUEUED" | "IN_PROGRESS" | "FINISHED" | "FAILED" | "CANCELLED";
export function mapDeploymentStatus(s: string): DeploymentStatus {
  if (s === "queued") return "QUEUED";
  if (s === "in_progress") return "IN_PROGRESS";
  if (s === "finished") return "FINISHED";
  if (s.startsWith("cancelled")) return "CANCELLED";
  return "FAILED";
}

export function createCoolifyClient(o: CoolifyOptions) {
  const http = new HttpClient({
    provider: "coolify",
    baseUrl: new URL("api/v1/", o.baseUrl.endsWith("/") ? o.baseUrl : `${o.baseUrl}/`).toString(),
    headers: () => ({ authorization: `Bearer ${o.token}` }),
    fetch: o.fetch,
    sleep: o.sleep,
    minIntervalMs: 100,
  });
  const enc = encodeURIComponent;

  return {
    async test() {
      const version = await http.request("version", { schema: z.string(), raw: true, accept: "text/plain" });
      const servers = await http.request("servers", { schema: z.array(serverSchema) });
      return { ok: true, version: version.replace(/"/g, ""), servers: servers.length };
    },
    listApplications: () => http.request("applications", { schema: z.array(appSchema) }),
    listServers: () => http.request("servers", { schema: z.array(serverSchema) }),
    listDeployments: (appUuid: string) =>
      http.request(`deployments/applications/${enc(appUuid)}`, {
        query: { skip: 0, take: 20 },
        schema: z.union([z.array(deploymentSchema), z.looseObject({ deployments: z.array(deploymentSchema) })]).transform((r) => (Array.isArray(r) ? r : r.deployments)),
      }),

    createApplication: (input: {
      projectUuid: string; serverUuid: string; environmentName: string; githubAppUuid?: string;
      gitRepository: string; gitBranch: string; domains: string; name: string;
    }) =>
      write(o, `création de l'application ${input.name}`, input, async () => {
        const path = input.githubAppUuid ? "applications/private-github-app" : "applications/public";
        const r = await http.request(path, {
          method: "POST",
          body: {
            project_uuid: input.projectUuid,
            server_uuid: input.serverUuid,
            environment_name: input.environmentName,
            ...(input.githubAppUuid ? { github_app_uuid: input.githubAppUuid } : {}),
            git_repository: input.gitRepository,
            git_branch: input.gitBranch,
            build_pack: "nixpacks",
            ports_exposes: "3000",
            name: input.name,
            domains: input.domains,
            redirect: "www", // un seul hôte canonique
            health_check_enabled: true,
            health_check_path: "/",
            instant_deploy: false,
          },
          schema: z.looseObject({ uuid: z.string() }),
        });
        return r.uuid;
      }, "dry-run-app"),

    listEnvs: (appUuid: string) => http.request(`applications/${enc(appUuid)}/envs`, { schema: z.array(envSchema) }),

    upsertEnv: (appUuid: string, key: string, value: string, exists: boolean) =>
      write(o, `variable ${key} de ${appUuid}`, { key }, () =>
        http.request(`applications/${enc(appUuid)}/envs`, { method: exists ? "PATCH" : "POST", body: { key, value, is_preview: false }, schema: z.unknown(), idempotent: true }), null),

    deploy: (appUuid: string) =>
      write(o, `déploiement de ${appUuid}`, { appUuid }, async () => {
        const r = await http.request("deploy", {
          query: { uuid: appUuid, force: false },
          schema: z.looseObject({ deployments: z.array(z.looseObject({ deployment_uuid: z.string() })) }),
          idempotent: false,
        });
        return r.deployments[0]?.deployment_uuid ?? null;
      }, "dry-run-deployment"),
  };
}

export type CoolifyClient = ReturnType<typeof createCoolifyClient>;
