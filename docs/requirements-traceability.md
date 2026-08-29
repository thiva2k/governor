# Governor requirement traceability

| Requirement | Implementation | Test / gate |
| --- | --- | --- |
| Derived safe-to-spend, including factual negative values | `dashboard-service`, `DashboardView` | `tests/components/dashboard.test.tsx`, unit suite |
| Protected balance omitted when hidden | `dashboard-service` conditional projection, settings visibility action | dashboard component contract; protected visibility action tests |
| Food Delivery priority and budget intervention copy | budget view model and `BudgetList` | `tests/components/budgets.test.tsx` |
| Exactly three deterministic weekly insights | `weekly-review.ts`, `weekly-review-service.ts` | `tests/unit/app/checkin/weekly-review.test.ts`, `tests/components/weekly-review.test.tsx` |
| Five-target mobile navigation and Add routes | `BottomNav`, `AddSheet` | navigation/Add component tests, `tests/e2e/features/task-flows.spec.ts` |
| Server Action owner/validation fail-closed behavior | settings visibility action and centralized policy | `tests/unit/app/settings/protected-savings-action.test.ts` |
| Dynamic authenticated feature pages | App Router route pages with `dynamic = "force-dynamic"` | typecheck, production build |
| Service-worker no-store security headers | `vercel.json` | PWA component/e2e contracts |

The original default-level mapping remains in `docs/superpowers/specs/2026-08-28-governor-mvp-design.md` §16. The Task 16 report records unconfigured mutation adapters explicitly.
