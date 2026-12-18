import "server-only";
import { getPrisma } from "@cockpit/db";

export const db = getPrisma();
