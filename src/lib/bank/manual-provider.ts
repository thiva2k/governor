import { MoneyValue } from "../domain/money";
import type {
  BankDataProvider,
  BankDisconnectCommand,
  ReadOnlyRefreshResult,
} from "./bank-provider";
import { normalizeReadOnlyTransaction } from "./sync-contract";
import {
  assertCurrency,
  assertExactMoney,
  assertLocalDate,
  assertNonEmptyText,
  assertUuid,
  isRecord,
  type BankAccount,
  type BankAccountType,
  type NormalizedBankTransaction,
} from "./provider-types";

export interface ManualProviderConfig {
  readonly ownerId: unknown;
  readonly accounts: readonly unknown[];
  readonly transactions: readonly unknown[];
  readonly connections: readonly unknown[];
}

interface StoredConnection {
  readonly id: string;
  readonly ownerId: string;
  readonly version: number;
}

/** The sole MVP provider: trusted in-memory snapshots with no credentials or external requests. */
export class ManualProvider implements BankDataProvider {
  readonly #ownerId: string;
  readonly #accounts: ReadonlyMap<string, BankAccount>;
  readonly #transactions: readonly NormalizedBankTransaction[];
  readonly #connections: ReadonlyMap<string, StoredConnection>;

  constructor(config: ManualProviderConfig) {
    assertUuid(config.ownerId, "owner");
    this.#ownerId = config.ownerId;
    this.#accounts = parseAccounts(config.accounts, this.#ownerId);
    this.#transactions = Object.freeze(config.transactions.map((transaction) => {
      if (!isRecord(transaction) || transaction.ownerId !== this.#ownerId) {
        throw new TypeError("transaction owner does not match provider owner");
      }
      const normalized = normalizeReadOnlyTransaction(transaction);
      if (normalized.provider !== "MANUAL") throw new TypeError("unsupported provider");
      if (!this.#accounts.has(normalized.accountId)) throw new TypeError("transaction account is not owned by provider");
      return normalized;
    }));
    this.#connections = new Map(config.connections.map((connection) => {
      const parsed = parseConnection(connection, this.#ownerId);
      return [parsed.id, parsed] as const;
    }));
  }

  async getAccounts(ownerId: string): Promise<readonly BankAccount[]> {
    this.assertOwner(ownerId);
    return Object.freeze([...this.#accounts.values()]);
  }

  async getBalance(accountId: string): Promise<MoneyValue> {
    return MoneyValue.parse(this.getAccount(accountId).balance);
  }

  async getTransactions(accountId: string, from: string, to: string): Promise<readonly NormalizedBankTransaction[]> {
    this.getAccount(accountId);
    assertLocalDate(from, "range start");
    assertLocalDate(to, "range end");
    if (from > to) throw new RangeError("date range start must not be after end");
    return Object.freeze(this.#transactions.filter((transaction) =>
      transaction.accountId === accountId && transaction.effectiveDate >= from && transaction.effectiveDate <= to,
    ));
  }

  async refreshConnection(connectionId: string): Promise<ReadOnlyRefreshResult> {
    this.getConnection(connectionId);
    return Object.freeze({
      kind: "READ_ONLY_REFRESH",
      provider: "MANUAL",
      connectionId,
      ownerId: this.#ownerId,
      status: "MANUAL",
      idempotent: true,
    });
  }

  async disconnect(connectionId: string, expectedVersion: number): Promise<BankDisconnectCommand> {
    const connection = this.getConnection(connectionId);
    if (!Number.isInteger(expectedVersion) || expectedVersion !== connection.version) {
      throw new RangeError("connection version does not match");
    }
    return Object.freeze({
      kind: "DISCONNECT_BANK_CONNECTION",
      connectionId,
      ownerId: this.#ownerId,
      provider: "MANUAL",
      expectedVersion,
      nextStatus: "DISCONNECTED",
    });
  }

  private assertOwner(ownerId: unknown): void {
    assertUuid(ownerId, "owner");
    if (ownerId !== this.#ownerId) throw new TypeError("owner does not match provider owner");
  }

  private getAccount(accountId: string): BankAccount {
    assertUuid(accountId, "account");
    const account = this.#accounts.get(accountId);
    if (!account) throw new TypeError("account is not owned by provider");
    return account;
  }

  private getConnection(connectionId: string): StoredConnection {
    assertUuid(connectionId, "connection");
    const connection = this.#connections.get(connectionId);
    if (!connection) throw new TypeError("connection is not owned by provider");
    return connection;
  }
}

function parseAccount(input: unknown, ownerId: string): BankAccount {
  if (!isRecord(input) || input.ownerId !== ownerId) throw new TypeError("account owner does not match provider owner");
  const { id, name, bank, type, balance, currency, isSpendingAccount, isSavingsAccount, isProtectedSavings, syncStatus } = input;
  assertUuid(id, "account");
  assertNonEmptyText(name, "account name");
  assertNonEmptyText(bank, "bank");
  if (!isAccountType(type)) throw new TypeError("account type is unsupported");
  assertExactMoney(balance, "balance");
  assertCurrency(currency, "currency");
  if (
    typeof isSpendingAccount !== "boolean" ||
    typeof isSavingsAccount !== "boolean" ||
    typeof isProtectedSavings !== "boolean"
  ) {
    throw new TypeError("account flags must be booleans");
  }
  if (syncStatus !== "MANUAL") throw new TypeError("manual account state must be MANUAL");
  return Object.freeze({ id, name, bank, type, balance, currency, isSpendingAccount, isSavingsAccount, isProtectedSavings, syncStatus });
}

function parseAccounts(inputs: readonly unknown[], ownerId: string): ReadonlyMap<string, BankAccount> {
  const accounts = new Map<string, BankAccount>();
  for (const input of inputs) {
    const account = parseAccount(input, ownerId);
    if (accounts.has(account.id)) throw new TypeError("duplicate account");
    accounts.set(account.id, account);
  }
  return accounts;
}

function parseConnection(input: unknown, ownerId: string): StoredConnection {
  if (!isRecord(input) || input.ownerId !== ownerId) throw new TypeError("connection owner does not match provider owner");
  const { id, provider, status, version } = input;
  assertUuid(id, "connection");
  if (provider !== "MANUAL" || status !== "MANUAL") throw new TypeError("manual connection state is unsupported");
  if (!Number.isInteger(version) || typeof version !== "number" || version < 0) throw new TypeError("connection version is invalid");
  return Object.freeze({ id, ownerId, version });
}

function isAccountType(value: unknown): value is BankAccountType {
  return value === "SPENDING" || value === "SAVINGS" || value === "CASH" || value === "CREDIT" || value === "OTHER";
}
