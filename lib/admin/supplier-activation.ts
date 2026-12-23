// Founder-confirmed manual operations only. Supplier research offers, trial
// availability, API documentation and account stock are not evidence of an
// automated provisioning integration or of paid customer delivery.
export type SupplierActivation = { method: 'link' | 'app'; label: string; note: string };
export const ACTIVATED_SUPPLIERS: Readonly<Record<string, SupplierActivation>> = {
  sanmao: { method: 'link', label: 'Manual subscription link', note: 'Current founder-used airport supplier. Manual subscription links; verify exact resale terms, limits and pricing before buying.' },
  vpn07: { method: 'link', label: 'Manual subscription link', note: 'Founder-used supplier with manual delivery. Keep commercial resale and promotion terms separate from retail and referral offers.' },
  climax: { method: 'app', label: 'Manual app credentials', note: 'Existing manual Android account workflow; no automatic provisioning or verified paid customer delivery is implied.' },
};
export function getSupplierActivation(id: string): SupplierActivation | undefined {
  return Object.prototype.hasOwnProperty.call(ACTIVATED_SUPPLIERS,id) ? ACTIVATED_SUPPLIERS[id] : undefined;
}
