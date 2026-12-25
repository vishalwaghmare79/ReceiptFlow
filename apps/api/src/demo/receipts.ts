// Made-up receipts for the demo. They are drawn when needed, so nothing is stored and the dates stay recent.
import type { ReceiptFields } from "@receiptflow/events";
import type { Category } from "../generated/prisma/client.js";

interface Shop {
  merchant: string;
  category: Category;
  items: [string, number][];
  taxPercent: number;
  /** The date is unreadable on purpose, so the visitor has to fill it in. */
  smudged?: boolean;
}

export const SHOPS = {
  stationery: {
    merchant: "Kaveri Stationers",
    category: "OFFICE_SUPPLIES",
    items: [
      ["Notebooks x 5", 450],
      ["Printer paper x 2", 550],
    ],
    taxPercent: 18,
  },
  taxi: {
    merchant: "Metro City Cabs",
    category: "TRAVEL",
    items: [
      ["Airport to office", 600],
      ["Waiting time", 40],
    ],
    taxPercent: 5,
    smudged: true,
  },
  dinner: {
    merchant: "Coastal Kitchen",
    category: "MEALS",
    items: [
      ["Seafood platter x 2", 2800],
      ["Rice and curry x 2", 1100],
      ["Fresh lime x 4", 500],
    ],
    taxPercent: 5,
  },
  lunch: {
    merchant: "Green Leaf Cafe",
    category: "MEALS",
    items: [
      ["Thali x 3", 750],
      ["Filter coffee x 3", 150],
    ],
    taxPercent: 5,
  },
  hotel: {
    merchant: "Hillview Residency",
    category: "LODGING",
    items: [["Room, 2 nights", 6400]],
    taxPercent: 12,
  },
  suite: {
    merchant: "Grand Meridian Hotel",
    category: "LODGING",
    items: [
      ["Suite, 1 night", 11500],
      ["Room service", 850],
    ],
    taxPercent: 18,
  },
  train: {
    merchant: "Deccan Rail Bookings",
    category: "TRAVEL",
    items: [["Pune to Mumbai, return", 1240]],
    taxPercent: 5,
  },
  software: {
    merchant: "Boardly Software",
    category: "SOFTWARE",
    items: [["Team plan, 1 month", 2400]],
    taxPercent: 18,
  },
  courier: {
    merchant: "QuickShip Couriers",
    category: "OTHER",
    items: [["Documents to Delhi", 380]],
    taxPercent: 18,
  },
  gifts: {
    merchant: "Petal Gift House",
    category: "OTHER",
    items: [
      ["Gift hamper", 1800],
      ["Greeting card", 120],
    ],
    taxPercent: 18,
  },
} satisfies Record<string, Shop>;
export type ShopName = keyof typeof SHOPS;
export const SHOP_NAMES = Object.keys(SHOPS) as ShopName[];

// Prices are whole rupees, and tax percentages are whole numbers, so these are exact.
const amountsOf = ({ items, taxPercent }: Shop) => {
  const subtotalMinor = items.reduce((sum, [, rupees]) => sum + rupees * 100, 0);
  const taxMinor = subtotalMinor * (taxPercent / 100);
  return { subtotalMinor, taxMinor: Math.round(taxMinor), totalMinor: subtotalMinor + Math.round(taxMinor) };
};
const toText = (minor: number) => (minor / 100).toFixed(2);

export const detailsOf = (name: ShopName, date: string) => {
  const { merchant, category } = SHOPS[name];
  const { taxMinor, totalMinor } = amountsOf(SHOPS[name]);
  return { merchant, category, purchasedOn: new Date(date), currency: "INR", totalMinor, taxMinor };
};

/** What reading this receipt gives. Prepared in advance, so the demo never uses the AI service. */
export const preparedFields = (name: ShopName, date: string): ReceiptFields => {
  const shop: Shop = SHOPS[name];
  const { taxMinor, totalMinor } = amountsOf(shop);
  return {
    merchant: shop.merchant,
    purchasedOn: shop.smudged ? null : date,
    currency: "INR",
    total: toText(totalMinor),
    tax: toText(taxMinor),
    category: shop.category,
  };
};

export const DEMO_MIME_TYPE = "image/svg+xml";
const KEY = /^demo\/([a-z]+)\/(\d{4}-\d{2}-\d{2})\//;

// The key says everything needed to draw the receipt again. The ID makes it unique.
export const demoFileKey = (name: ShopName, date: string, id: string) => `demo/${name}/${date}/${id}`;

const longDate = new Intl.DateTimeFormat("en-IN", { dateStyle: "long", timeZone: "UTC" });

export const drawReceipt = (name: ShopName, date: string) => {
  const shop: Shop = SHOPS[name];
  const { subtotalMinor, taxMinor, totalMinor } = amountsOf(shop);
  let y = 330;
  const row = (label: string, value: string, look = "") => {
    y += 48;
    return `<text x="60" y="${y}" ${look}>${label}</text><text x="540" y="${y}" text-anchor="end" ${look}>${value}</text>`;
  };
  const line = () => `<path d="M60 ${y + 24}H540" stroke="#222" stroke-dasharray="7 5"/>`;
  const items = shop.items.map(([label, rupees]) => row(label, toText(rupees * 100))).join("");
  const firstLine = line();
  y += 20;
  const sums = row("Subtotal", toText(subtotalMinor)) + row(`GST ${shop.taxPercent}%`, toText(taxMinor));
  const secondLine = line();
  y += 24;
  const total = row("TOTAL", `INR ${toText(totalMinor)}`, 'font-weight="bold" font-size="30"');
  const smudge = shop.smudged
    ? '<path d="M250 205q60-26 130 2t110-6v34q-60 22-120 4t-120 4z" fill="#8d8578" opacity="0.93"/>'
    : "";
  const height = y + 130;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="${height}" viewBox="0 0 600 ${height}"><rect width="600" height="${height}" fill="#fdfcf7"/><g font-family="Consolas, Menlo, monospace" font-size="22" fill="#222"><g text-anchor="middle"><text x="300" y="90" font-size="34" font-weight="bold">${shop.merchant}</text><text x="300" y="130">14 Example Road, Pune</text><text x="300" y="220">Date: ${longDate.format(new Date(date))}</text><text x="300" y="${height - 40}" font-size="18" fill="#6b6b6b">Sample receipt for the demo</text></g>${smudge}<text x="60" y="310" font-weight="bold">Item</text><text x="540" y="310" text-anchor="end" font-weight="bold">Amount</text><path d="M60 330H540" stroke="#222" stroke-dasharray="7 5"/>${items}${firstLine}${sums}${secondLine}${total}</g></svg>`;
};

/** The picture for a demo receipt, or null when the key is for an uploaded file. */
export const drawFromKey = (key: string) => {
  const [, name, date] = KEY.exec(key) ?? [];
  return name && date && name in SHOPS ? Buffer.from(drawReceipt(name as ShopName, date)) : null;
};
