# Governor

Foundation scaffold for the Governor MVP.

## Stack

- Next.js: 16.3.3
- React: 19.2.8
- TypeScript: 6.0.2
- Prisma: 7.10.0
- Tailwind CSS: 4.3.3
- Playwright: 1.62.1
- Vitest: 4.1.11
- ESLint: 9.39.3

## Scripts

- `pnpm lint`
- `pnpm typecheck`
- `pnpm test:unit`
- `pnpm test:integration`
- `pnpm test:components`
- `pnpm test:e2e`
- `pnpm build`
- `pnpm exec prisma validate`

## Notes

- `next lint` is no longer used in this baseline because Next 16 removed it.
- Tailwind CSS 4 is wired via `@tailwindcss/postcss`.
- ESLint uses flat config (`eslint.config.mjs`) and `eslint .`.
- Prisma 7 reads `DATABASE_URL` from `prisma.config.ts`; the schema uses the
  `prisma-client` generator with an explicit generated-client output path.
- Playwright is configured to launch a Next server during tests and execute a mobile
  browser baseline smoke check on `/`.
- Empty integration and component suites are allowed to pass during this task
  (`passWithNoTests: true`), while preserving room for future tests.

## Environment

Copy `.env.example` to `.env` and replace its placeholders before using Prisma.
Authentication and job-provider variables are introduced with their respective
features, rather than predeclared by this foundation task.
