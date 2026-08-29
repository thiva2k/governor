import type { MoneyValue } from "../domain/money";
import type { BankAccount, BankProviderId, NormalizedBankTransaction } from "./provider-types";

/** Read-only provider boundary. It intentionally cannot move money in the MVP. */
export interface BankDataProvider {
  getAccounts(ownerId: string): Promise<readonly BankAccount[]>;
  getBalance(accountId: string): Promise<MoneyValue>;
  getTransactions(accountId: string, from: string, to: string): Promise<readonly NormalizedBankTransaction[]>;
  refreshConnection(connectionId: string): Promise<ReadOnlyRefreshResult>;
  disconnect(connectionId: string, expectedVersion: number): Promise<BankDisconnectCommand>;
}

/** Future-only port. Never inject this into ManualProvider, sync, jobs, or background contexts. */
export interface PaymentInitiationPort {
  initiatePayment(request: PaymentInitiationRequest): Promise<never>;
}

/** Future-only request: official OAuth/API integrations keep encrypted tokens server-side and redact logs. */
export interface PaymentInitiationRequest {
  readonly provider: BankProviderId;
  readonly payload: Readonly<Record<string, string | number | boolean>>;
}

export const PAYMENT_INITIATION_PORT_UNAVAILABLE =
  "PaymentInitiationPort is intentionally unavailable in MVP" as const;
export type PaymentInitiationPortUnavailable = typeof PAYMENT_INITIATION_PORT_UNAVAILABLE;

export interface ReadOnlyRefreshResult {
  readonly kind: "READ_ONLY_REFRESH";
  readonly provider: "MANUAL";
  readonly connectionId: string;
  readonly ownerId: string;
  readonly status: "MANUAL";
  readonly idempotent: true;
}

/** A persistence descriptor only; executing it is the BankConnection repository's responsibility. */
export interface BankDisconnectCommand {
  readonly kind: "DISCONNECT_BANK_CONNECTION";
  readonly connectionId: string;
  readonly ownerId: string;
  readonly provider: "MANUAL";
  readonly expectedVersion: number;
  readonly nextStatus: "DISCONNECTED";
}
