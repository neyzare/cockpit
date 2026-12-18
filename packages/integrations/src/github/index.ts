import { z } from "zod";
import { parseNextVersion } from "@cockpit/core";
import { HttpClient, IntegrationError } from "../http.ts";

/** Lecture seule : version de `next` d'un dépôt (lockfile), et dernière version publiée sur npm. */
export function createGithubClient(o: { token: string; fetch?: typeof fetch; sleep?: (ms: number) => Promise<void> }) {
  const gh = new HttpClient({
    provider: "github",
    baseUrl: "https://api.github.com/",
    headers: () => ({ authorization: `Bearer ${o.token}`, "x-github-api-version": "2022-11-28" }),
    fetch: o.fetch,
    sleep: o.sleep,
  });
  const npm = new HttpClient({ provider: "npm", baseUrl: "https://registry.npmjs.org/", fetch: o.fetch, sleep: o.sleep });

  return {
    async test() {
      await gh.request("rate_limit", { schema: z.looseObject({}) });
      return { ok: true };
    },
    /** repoUrl : https://github.com/owner/repo(.git) */
    async nextVersion(repoUrl: string, branch: string): Promise<string | null> {
      const m = /github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(repoUrl);
      if (!m?.[1] || !m[2] || /^\.+$/.test(m[1]) || /^\.+$/.test(m[2])) return null;
      for (const file of ["pnpm-lock.yaml", "package-lock.json", "package.json"]) {
        try {
          const text = await gh.request(`repos/${m[1]}/${m[2]}/contents/${file}`, { query: { ref: branch }, schema: z.string(), raw: true, accept: "application/vnd.github.raw+json" });
          const v = parseNextVersion(text);
          if (v) return v;
        } catch (e) {
          if (!(e instanceof IntegrationError && e.status === 404)) throw e;
        }
      }
      return null;
    },
    latestNext: () => npm.request("next/latest", { schema: z.looseObject({ version: z.string() }) }).then((r) => r.version),
  };
}
