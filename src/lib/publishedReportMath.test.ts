import { describe, expect, it } from "vitest";
import { calculatePublishedReportTotals } from "./publishedReportMath";

describe("calculatePublishedReportTotals", () => {
  it("keeps October's 194,000 billed separate from 193,400 actually collected", () => {
    expect(calculatePublishedReportTotals({
      billed: 194000,
      collected: 193400,
      otherIncome: 0,
      loanTaken: 0,
      expense: 0,
      loanRepaid: 0,
      openingCash: 0,
    })).toEqual({
      billed: 194000,
      collected: 193400,
      billDue: 600,
      totalCollection: 193400,
      totalExpense: 0,
      net: 193400,
    });
  });
});