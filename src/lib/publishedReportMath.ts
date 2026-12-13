export type PublishedReportAmounts = {
  billed: number;
  collected: number;
  otherIncome: number;
  loanTaken: number;
  expense: number;
  loanRepaid: number;
  openingCash: number;
};

export function calculatePublishedReportTotals(amounts: PublishedReportAmounts) {
  const billed = Number(amounts.billed) || 0;
  const collected = Number(amounts.collected) || 0;
  const otherIncome = Number(amounts.otherIncome) || 0;
  const loanTaken = Number(amounts.loanTaken) || 0;
  const expense = Number(amounts.expense) || 0;
  const loanRepaid = Number(amounts.loanRepaid) || 0;
  const openingCash = Number(amounts.openingCash) || 0;
  const totalCollection = collected + otherIncome + loanTaken;
  const totalExpense = expense + loanRepaid;

  return {
    billed,
    collected,
    billDue: Math.max(0, billed - collected),
    totalCollection,
    totalExpense,
    net: openingCash + totalCollection - totalExpense,
  };
}