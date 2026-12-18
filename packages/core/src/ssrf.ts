import { BlockList, isIP } from "node:net";

/** Plages interdites comme cible d'un check (SSRF) : privé, loopback, link-local, CGNAT (dont Tailscale), métadonnées, réservé. */
const blocked = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blocked.addSubnet(net, prefix, "ipv4");
}
for (const [net, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["64:ff9b::", 96],
  ["64:ff9b:1::", 48],
  ["2001::", 32],
  ["2002::", 16],
  ["100::", 64],
  ["2001:db8::", 32],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const) {
  blocked.addSubnet(net, prefix, "ipv6");
}

export function isForbiddenIp(ip: string): boolean {
  const family = isIP(ip);
  if (family === 0) return true;
  if (family === 4) return blocked.check(ip, "ipv4");
  const lower = ip.toLowerCase();
  // IPv4 encapsulée (::ffff:a.b.c.d ou ::ffff:7f00:1) : on juge l'IPv4
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
  if (mapped?.[1]) return isForbiddenIp(mapped[1]);
  const hexMapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(lower);
  if (hexMapped?.[1] && hexMapped[2]) {
    const hi = parseInt(hexMapped[1], 16);
    const lo = parseInt(hexMapped[2], 16);
    return isForbiddenIp(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  }
  return blocked.check(ip, "ipv6");
}

/** Validation statique d'une URL surveillée (la résolution DNS est faite par l'appelant). */
export function assertMonitorableUrl(raw: string): URL {
  const url = new URL(raw);
  if (url.protocol !== "https:") throw new Error("Seules les URL https:// sont autorisées");
  if (url.username || url.password) throw new Error("Identifiants interdits dans l'URL");
  if (url.port && url.port !== "443") throw new Error("Port non standard interdit");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) && isForbiddenIp(host)) throw new Error("Adresse IP interdite");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".ts.net")) {
    throw new Error("Nom d'hôte interne interdit");
  }
  return url;
}
