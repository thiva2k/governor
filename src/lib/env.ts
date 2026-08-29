import { z } from "zod";

const NodeEnv = z.enum(["development", "test", "production"]).default("development");

const envSchema = z.object({
  NODE_ENV: NodeEnv,
  DATABASE_URL: z.string().min(1).optional(),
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
