const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });

export const formatMinor = (minor: number) => rupees.format(minor / 100);

// Works on the text itself, because multiplying decimals by 100 can lose a paisa.
export const parseToMinor = (text: string): number | null => {
  const match = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(text.replaceAll(",", "").trim());
  return match ? Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0")) : null;
};
