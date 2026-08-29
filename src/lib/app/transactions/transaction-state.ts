export type TransactionState = "PENDING" | "POSTED" | "VOIDED" | "REVERSED" | "AMENDED";
export type PostingState = "PENDING" | "CLEARED" | "FAILED" | "CANCELLED";

const transactionTransitions: Readonly<Record<TransactionState, readonly TransactionState[]>> = {
  PENDING: ["POSTED", "VOIDED"],
  POSTED: ["REVERSED", "AMENDED"],
  VOIDED: [],
  REVERSED: [],
  AMENDED: [],
};

const postingTransitions: Readonly<Record<PostingState, readonly PostingState[]>> = {
  PENDING: ["CLEARED", "FAILED", "CANCELLED"],
  CLEARED: [],
  FAILED: [],
  CANCELLED: [],
};

function transition<State extends string>(
  currentState: State,
  nextState: State,
  version: number,
  allowed: Readonly<Record<State, readonly State[]>>,
): { readonly nextState: State; readonly nextVersion: number } {
  if (currentState === nextState) {
    throw new RangeError("A same-state transition is not allowed");
  }
  if (!allowed[currentState].includes(nextState)) {
    throw new RangeError(`Transition from ${currentState} to ${nextState} is not allowed`);
  }
  return Object.freeze({ nextState, nextVersion: version + 1 });
}

export function transitionTransactionState(
  currentState: TransactionState,
  nextState: TransactionState,
  version: number,
): { readonly nextState: TransactionState; readonly nextVersion: number } {
  return transition(currentState, nextState, version, transactionTransitions);
}

export function transitionPostingState(
  currentState: PostingState,
  nextState: PostingState,
  version: number,
): { readonly nextState: PostingState; readonly nextVersion: number } {
  return transition(currentState, nextState, version, postingTransitions);
}
