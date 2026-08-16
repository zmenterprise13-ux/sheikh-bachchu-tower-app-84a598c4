/**
 * Maps duplicate-payment guard errors raised by the database trigger
 * `guard_duplicate_payment_request` / `apply_payment_request` into
 * friendly bilingual messages.
 */
export function paymentErrorMessage(raw: string | undefined | null, lang: "bn" | "en"): string {
  const m = (raw ?? "").toLowerCase();

  if (m.includes("already fully paid")) {
    return lang === "bn"
      ? "এই বিলটি ইতিমধ্যে সম্পূর্ণ পরিশোধিত — নতুন পেমেন্ট দরকার নেই।"
      : "This bill is already fully paid — no new payment needed.";
  }
  if (m.includes("already in progress")) {
    return lang === "bn"
      ? "এই বিলের জন্য একটি পেমেন্ট রিকোয়েস্ট ইতিমধ্যে জমা আছে, অনুমোদনের অপেক্ষায়।"
      : "A payment request for this bill is already submitted and awaiting approval.";
  }
  if (m.includes("would overpay")) {
    return lang === "bn"
      ? "এই অনুমোদনে বিলের চেয়ে বেশি টাকা জমা হয়ে যাবে। অ্যামাউন্ট ঠিক করুন।"
      : "Approving this would exceed the bill total. Please correct the amount.";
  }
  if (m.includes("bill not found")) {
    return lang === "bn" ? "বিল খুঁজে পাওয়া যায়নি।" : "Bill not found.";
  }
  if (m.includes("amount must be greater than zero") || m.includes("zero amount not allowed")) {
    return lang === "bn" ? "টাকার পরিমাণ ০ এর বেশি হতে হবে।" : "Amount must be greater than zero.";
  }
  return raw || (lang === "bn" ? "সমস্যা হয়েছে" : "Something went wrong");
}
