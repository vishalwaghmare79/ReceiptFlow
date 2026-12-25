const DEFAULT_CURRENCY = "INR";

export const toAmountText = (minor: number | null) =>
  minor === null ? "" : `${Math.floor(minor / 100)}.${String(minor % 100).padStart(2, "0")}`;

// Amounts are kept in hundredths for every currency.
export const formatMinor = (minor: number, currency: string | null) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: currency ?? DEFAULT_CURRENCY,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(minor / 100);

// Works on the text itself, because multiplying decimals by 100 can lose a paisa.
export const parseToMinor = (text: string): number | null => {
  const match = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(text.replaceAll(",", "").trim());
  return match ? Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0")) : null;
};
