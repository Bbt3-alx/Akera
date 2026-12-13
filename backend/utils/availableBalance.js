// Evaluate on the same document and in the same write as the debit.
export function availableBalanceAtLeast(amount) {
  return {
    $gte: [
      { $subtract: ["$balance", { $ifNull: ["$reservedBalance", 0] }] },
      amount,
    ],
  };
}
