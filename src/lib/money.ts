const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export const plainCents = (cents: number) => `${cents < 0 ? "-" : ""}${Math.trunc(Math.abs(cents) / 100)}.${String(Math.abs(cents) % 100).padStart(2, "0")}`;

export const formatCents = (cents: number) => usd.format(cents / 100);
