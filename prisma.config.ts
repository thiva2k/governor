import "dotenv/config";
import { defineConfig } from "prisma/config";

const shadowDatabaseUrl = process.env.SHADOW_DATABASE_URL?.trim();

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: process.env.DATABASE_URL
    ? {
      url: process.env.DATABASE_URL,
      ...(shadowDatabaseUrl === undefined || shadowDatabaseUrl === "" ? {} : { shadowDatabaseUrl }),
    }
    : undefined,
});
