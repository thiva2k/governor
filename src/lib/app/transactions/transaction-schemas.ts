import { z } from "zod";

import { MoneyValue } from "../../domain/money";

const moneyString = z
  .string()
  .regex(/^(?:0|[1-9]\d*)\.\d{2}$/, "Money must be a non-negative two-decimal string")
  .transform((value) => MoneyValue.parse(value));

const identifier = z.string().trim().min(1);
const version = z.number().int().nonnegative();
const transactionState = z.enum(["PENDING", "POSTED", "VOIDED", "REVERSED", "AMENDED"]);
const postingStatus = z.enum(["PENDING", "CLEARED", "FAILED", "CANCELLED"]);
const transactionKind = z.enum(["EXPENSE", "INCOME", "TRANSFER", "SAVINGS", "ADJUSTMENT"]);
const postingDirection = z.enum(["DEBIT", "CREDIT"]);

const transactionHeaderSchema = z.object({
  id: identifier,
  kind: transactionKind,
  state: transactionState,
  amount: moneyString,
  currency: z.string().regex(/^[A-Z]{3}$/),
  effectiveDate: z.iso.date(),
  expectedVersion: version,
}).strict();

const basePostingSchema = z.object({
  id: identifier,
  accountId: identifier,
  amount: moneyString,
  direction: postingDirection,
  status: postingStatus,
  expectedVersion: version,
  merchant: z.string().max(500).optional(),
  notes: z.string().max(2_000).optional(),
}).strict();

export const createTransactionInputSchema = z.object({
  userId: identifier,
  idempotencyKey: identifier,
  transaction: transactionHeaderSchema.extend({ state: z.enum(["PENDING", "POSTED"]) }).strict(),
  postings: z.array(basePostingSchema).min(2),
}).strict();

export const transactionTransitionInputSchema = z.object({
  userId: identifier,
  idempotencyKey: identifier,
  transaction: transactionHeaderSchema,
  nextState: transactionState,
}).strict();

export const reversalInputSchema = z.object({
  userId: identifier,
  idempotencyKey: identifier,
  source: z.object({
    id: identifier,
    kind: transactionKind,
    state: transactionState,
    version,
    expectedVersion: version,
    amount: moneyString,
    currency: z.string().regex(/^[A-Z]{3}$/),
    effectiveDate: z.iso.date(),
    postings: z.array(basePostingSchema.extend({ version, reversed: z.boolean() }).strict()).min(2),
  }).strict(),
}).strict();

export type CreateTransactionInput = z.output<typeof createTransactionInputSchema>;
export type TransactionTransitionInput = z.output<typeof transactionTransitionInputSchema>;
export type ReversalInput = z.output<typeof reversalInputSchema>;
