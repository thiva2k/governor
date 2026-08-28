import { z } from "zod";

const NodeEnv = z.enum(["development", "test", "production"]).default("development");

const envSchema = z.object({
  NODE_ENV: NodeEnv,
  DATABASE_URL: z.string().optional(),
  DIRECT_URL: z.string().optional(),
  AUTH_SECRET: z.string().optional(),
  NEXTAUTH_SECRET: z.string().optional(),
  NEXTAUTH_URL: z.string().url().optional(),
  GITHUB_ID: z.string().optional(),
  GITHUB_SECRET: z.string().optional(),
  APP_BASE_URL: z.string().url().default("http://localhost:3000"),
  VERCEL_ENV: z.string().optional(),
  QSTASH_TOKEN: z.string().optional(),
  QSTASH_URL: z.string().url().optional(),
  PRISMA_CLIENT_ENGINE_TYPE: z.string().optional(),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  throw new Error(
    `Environment validation failed:\n${parsed.error
      .format()
      ._errors.join(", ") || "Unknown validation error"}`,
  );
}

export const env = parsed.data;
