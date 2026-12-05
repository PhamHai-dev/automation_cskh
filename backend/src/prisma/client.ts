import { env } from '../config/env';
import { PrismaClient } from '@prisma/client';

const globalForPrisma = global as unknown as { prisma: PrismaClient };

export const prisma =
  globalForPrisma.prisma ||
  new PrismaClient({
    // Product runtime is pinned to the local MySQL datasource. This prevents
    // a stale parent-process prisma:// URL from reaching the MySQL client.
    datasources: { db: { url: 'mysql://root:root@localhost:3306/automation_cskh' } },
    log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;
