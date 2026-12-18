// Constantes pures, importables côté navigateur (aucune dépendance Node).
export const RECORD_TYPES = ["A", "AAAA", "CNAME", "MX", "TXT", "CAA"] as const;
export type RecordType = (typeof RECORD_TYPES)[number];
