// Read-only supplier activity. Currency totals are recorded order amounts,
// not settled cash, expenses, or profit. Provider telemetry is not connected.
export interface CurrencyAmount {
  currency: string;
  ordersWithAmount: number;
  amountCents: number;
}
export interface SupplierOperationsRow {
  supplierId: string | null; // null = missing or unrecognized supplier attribution
  orders: number;
  paid: number;
  delivered: number;
  other: number;
  customers: number;
  activeCustomers: number; // internal status, not external activation confirmation
  paidAmounts: CurrencyAmount[];
  deliveredAmounts: CurrencyAmount[];
  missingAmounts: number;
}
export type ProviderConnection = { state: "not-connected" | "connection-failed" } | { state: "connected"; balance:number; currency:"RUB" | "USD"; checkedAt:string };
export interface SupplierOperationsSnapshot {
  updatedAt: string;
  rows: SupplierOperationsRow[];
  connections: Record<string, ProviderConnection>;
}
export function emptySupplierRow(supplierId: string | null): SupplierOperationsRow {
  return {supplierId, orders:0, paid:0, delivered:0, other:0, customers:0, activeCustomers:0, paidAmounts:[], deliveredAmounts:[], missingAmounts:0};
}
