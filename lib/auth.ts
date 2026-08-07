import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

// Hash de senha com scrypt (sem dependencia externa). Formato: salt:hash em hex.
export function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string) {
  const [salt, hash] = String(stored || "").split(":");
  if (!salt || !hash) return false;
  const candidate = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

export const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60; // 30 dias
export const EXTENSION_TOKEN_MAX_AGE_SECONDS = 7 * 24 * 60 * 60; // 7 dias
export const EXTENSION_SIMULATION_TOKEN_MAX_AGE_SECONDS = 15 * 60; // 15min
