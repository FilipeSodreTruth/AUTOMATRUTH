import { PrismaClient } from "@prisma/client";
import { withProductionPoolDefaults } from "@/lib/prisma-url";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };
const runtimeDatabaseUrl = withProductionPoolDefaults(process.env.DATABASE_URL, process.env.NODE_ENV === "production");

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    ...(runtimeDatabaseUrl ? { datasources: { db: { url: runtimeDatabaseUrl } } } : {}),
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"]
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
