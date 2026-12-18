/** Version de `next` installée, lue dans un lockfile pnpm ou npm (ou à défaut le package.json). */
export function parseNextVersion(file: string): string | null {
  const pnpm = /\n\s+next:\s*\n\s+specifier:[^\n]*\n\s+version:\s*'?(\d+\.\d+\.\d+[^\s('"]*)/.exec(file);
  if (pnpm?.[1]) return pnpm[1];
  const npm = /"node_modules\/next":\s*\{\s*"version":\s*"(\d+\.\d+\.\d+[^"]*)"/.exec(file);
  if (npm?.[1]) return npm[1];
  const pkg = /"next":\s*"[\^~]?(\d+\.\d+\.\d+)"/.exec(file);
  return pkg?.[1] ?? null;
}

export function compareSemver(a: string, b: string): number {
  const pa = a.split(/[.-]/).slice(0, 3).map(Number);
  const pb = b.split(/[.-]/).slice(0, 3).map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return Math.sign(d);
  }
  return 0;
}
