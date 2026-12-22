// Public supplier information only. No login credentials, PINs or access URLs.
export type AccessMethod = 'link' | 'app';
export type SupplierStatus = 'test-only' | 'awaiting-quote' | 'on-hold';
export interface VpnSupplier {
  id: string;
  name: string;
  platforms: readonly string[];
  methods: readonly AccessMethod[];
  status: SupplierStatus;
  cost: string;
  bandwidth: string;
  notes: string;
  portal: string;
  download?: string;
}

export const VPN_SUPPLIERS: readonly VpnSupplier[] = [
  { id: 'sanmao', name: 'Sanmao (current provider)', platforms: ['Compatible subscription clients'], methods: [], status: 'awaiting-quote',
    cost: 'Current portal: actual paid plan price and wholesale rights to confirm', bandwidth: 'Check the selected plan allowance',
    notes: 'Founder identified this existing provider. Track as a reference; do not assume consumer plans permit resale.',
    portal: 'https://gw-2.smjc2.com/#/login' },
  { id: 'sonnet', name: 'SonnetVPN', platforms: ['Android','iOS','Windows','macOS','Linux','Android TV','Apple TV'], methods: [], status: 'awaiting-quote', cost: 'Retail from RUB 129/month; partner quote pending', bandwidth: 'Unlimited advertised', notes: 'Happ subscription-link service; three-day trial advertised; verify wholesale rights.', portal: 'https://sonnet.website/' },
  { id: 'climax', name: 'Climax VPN', platforms: ['Android'], methods: ['app'], status: 'test-only',
    cost: '30 free test accounts; $15 / 30 monthly accounts thereafter (quoted public pack)',
    bandwidth: 'Retail unlimited; partner allowance to confirm',
    notes: 'Test the individual account and obtain resale confirmation before delivering. iOS, macOS and Windows are not confirmed released.',
    portal: 'https://partner.climaxvpn.com/', download: 'https://climaxvpn.com/' },
  { id: 'enova', name: 'EnovaVPN', platforms: ['Android', 'iOS', 'Windows', 'macOS', 'Android TV'], methods: ['app'], status: 'awaiting-quote',
    cost: 'Quote pending; provider advertises pay-after-sale',
    bandwidth: 'Unlimited paid plans advertised; reseller limits to confirm',
    notes: '10 simultaneous connections advertised; other page claims unlimited. Confirm PIN terms, device limits, API and permitted markets.',
    portal: 'https://www.enovavpn.com/vpn-reseller', download: 'https://www.enovavpn.com/download' },
  { id: 'artemida', name: 'Artemida VPN', platforms: ['Android', 'iOS', 'Windows', 'macOS', 'Linux'], methods: ['link'], status: 'awaiting-quote',
    cost: '120 RUB / 30 days (2 devices); 110 RUB for 1 device', bandwidth: 'Unlimited key option in public API',
    notes: 'API balance minimum and permitted regions not confirmed. Retail accounts cannot be resold; use authorized partner keys.',
    portal: 'https://artemida.cc/own-vpn' },
  { id: 'hiddifysales', name: 'HiddifySales', platforms: ['Compatible subscription clients'], methods: ['link'], status: 'awaiting-quote',
    cost: 'Partner quote pending', bandwidth: 'Unlimited not confirmed', notes: 'Individual subscription URLs; API renewal supports same link.',
    portal: 'https://hiddifysales.com/en/partners' },
  { id: 'royalnetwork', name: 'RoyalNetwork', platforms: ['Compatible subscription clients'], methods: ['link'], status: 'awaiting-quote',
    cost: 'Partner rate and minimum pending', bandwidth: 'Unlimited plans advertised', notes: 'Trial signup failed; official support inquiry sent.',
    portal: 'https://royalnet.work/plans' },
  { id: 'lumeraya', name: 'Lumeraya', platforms: ['Compatible subscription clients'], methods: ['link'], status: 'awaiting-quote',
    cost: 'Wholesale pack quote pending', bandwidth: 'Unlimited paid tier advertised', notes: 'Free trial not activated; confirm on-demand resale.',
    portal: 'https://lumeraya.com/partners' },
  { id: 'lumsub', name: 'LumSub', platforms: ['Clash / Mihomo', 'Hiddify', 'Shadowrocket'], methods: ['link'], status: 'on-hold',
    cost: '$50 opening balance; quote pending', bandwidth: 'Allowance or usage-based', notes: 'Individual links available, but capped data and deposit do not meet current requirements.',
    portal: 'https://lumsub.com/partners.html' },
  { id: 'worldvpn', name: 'WorldVPN', platforms: ['Android', 'iOS', 'Windows', 'macOS', 'Linux'], methods: ['app'], status: 'on-hold',
    cost: '$1/month per customer; $100 for 100 PINs', bandwidth: 'Unlimited paid reseller plan; 3 simultaneous connections',
    notes: 'Founder tested free Mac app successfully. Hold until affordable bulk purchase; REST API later.',
    portal: 'https://worldvpn.net/become-a-vpn-reseller', download: 'https://worldvpn.net/download-vpn-application' },
  { id: 'vox', name: 'Vox VPN', platforms: ['Compatible VPN clients'], methods: ['link'], status: 'awaiting-quote',
    cost: '$1.49/month; $25 opening credit', bandwidth: 'Unlimited advertised; 5 devices',
    notes: 'API configs; ready-made app/branding and exact supported clients must be confirmed.',
    portal: 'https://vox-vpn.com/white-label-vpn' },
  { id: 'vpnresellers', name: 'VPNresellers', platforms: ['Android', 'Windows', 'macOS', 'Android TV'], methods: ['app', 'link'], status: 'on-hold',
    cost: '$1.99/month; $25 opening credit', bandwidth: 'Unlimited advertised',
    notes: 'No free demo; iOS partner access and link compatibility need confirmation.',
    portal: 'https://www.vpnresellers.com/', download: 'https://www.vpnresellers.com/' },
  { id: 'resellvpn', name: 'Resell VPN', platforms: ['Android', 'Windows', 'macOS', 'Android TV'], methods: ['app', 'link'], status: 'on-hold',
    cost: '$1.75/month; $20 opening credit', bandwidth: 'Unlimited advertised; up to 10 devices',
    notes: 'iOS native app pending; verify live trial before any purchase.',
    portal: 'https://resellvpn.com/', download: 'https://resellvpn.com/' },
  { id: 'vpnhood', name: 'VpnHood!', platforms: ['Android', 'iOS', 'Windows', 'macOS', 'Android TV'], methods: ['app'], status: 'on-hold',
    cost: '$2/month; $200 opening credit', bandwidth: 'Partner allowance to confirm',
    notes: 'No current deposit budget; app code delivery, WHMCS optional.',
    portal: 'https://www.vpnhood.com/reseller/partner/', download: 'https://www.vpnhood.com/' },
  { id: 'vitamindata', name: 'VitaminDATA', platforms: ['Compatible subscription clients'], methods: ['link'], status: 'on-hold',
    cost: 'From $1.50 / 100 GB', bandwidth: 'Capped', notes: 'Free trial activated; founder rejected bandwidth-limited paid plans.',
    portal: 'https://vitamindata.net/reseller' },
  { id: 'purevpn', name: 'PureVPN', platforms: ['Partner devices pending'], methods: [], status: 'awaiting-quote',
    cost: 'Quote pending', bandwidth: 'Partner terms pending', notes: 'Private-label inquiry sent. Do not allocate until partner access and price are confirmed.',
    portal: 'https://www.purevpn.com/' },
  { id: 'keepsolid', name: 'KeepSolid', platforms: ['Partner devices pending'], methods: [], status: 'awaiting-quote',
    cost: 'Quote pending', bandwidth: 'Partner terms pending', notes: 'OEM SDK and commercial arrangement inquiry sent.',
    portal: 'https://www.keepsolid.com/' },
  { id: 'adguard', name: 'AdGuard VPN', platforms: ['Partner devices pending'], methods: [], status: 'awaiting-quote',
    cost: 'Quote pending', bandwidth: 'Partner terms pending', notes: 'SDK and reseller inquiry sent; free-tier sponsorship not confirmed.',
    portal: 'https://adguard-vpn.com/' },
  { id: 'octohide', name: 'Octohide', platforms: ['Partner devices pending'], methods: [], status: 'awaiting-quote',
    cost: 'Quote pending', bandwidth: 'Partner terms pending', notes: 'Ad-funded partnership inquiry sent; no authorized STEA access yet.',
    portal: 'https://octohide.com/' },
  { id: 'vpnsuper', name: 'VPN Super', platforms: ['Partner devices pending'], methods: [], status: 'awaiting-quote',
    cost: 'Quote pending', bandwidth: 'Partner terms pending', notes: 'Ad-supported collaboration inquiry sent; no authorized STEA access yet.',
    portal: 'https://www.superunlimited.com/' },
  { id: 'vargo', name: 'VARGO Partners', platforms: ['Compatible subscription clients'], methods: [], status: 'awaiting-quote', cost: '150 RUB / month; no deposit advertised', bandwidth: 'Confirm exact data limits', notes: 'Provider collects payment and credits markup; investigate settlement and markets.', portal: 'https://vargopartners.com/' },
  { id: 'satzone', name: 'Satzone UK', platforms: ['Android','Android TV','Fire TV'], methods: [], status: 'on-hold', cost: '£6/year BASIC; minimum 10 accounts', bandwidth: 'Not confirmed', notes: 'Annual prepayment; one active connection. Hold.', portal: 'https://www.satzone.uk/resellers/' },
  { id: 'wlvpn', name: 'WL-VPN', platforms: ['Android','Windows','Android TV','Fire TV'], methods: [], status: 'awaiting-quote', cost: '£2/month; minimum top-up pending', bandwidth: 'Not confirmed', notes: '24-hour trial needs positive credit. App and API terms to confirm.', portal: 'https://wl-vpn.com/pricing/' },
  { id: 'symlex', name: 'Symlex VPN', platforms: ['Android','iOS','Windows','macOS','Linux'], methods: [], status: 'awaiting-quote', cost: 'Quote pending', bandwidth: 'Unlimited advertised', notes: 'Reseller program; exact price, app and partner limits pending.', portal: 'https://symlexvpn.com/vpn-reseller/' },
  { id: 'colitu', name: 'Colitu Business', platforms: ['Colitu native apps'], methods: [], status: 'on-hold', cost: '£1.60/month, minimum 10 accounts', bandwidth: 'Partner allowance unconfirmed', notes: 'Prepaid minimum; brand and API limitations need review.', portal: 'https://business.colitu.com/en/white-label/pricing' },
  { id: 'vpnshop', name: 'VpnShop', platforms: ['Android','iOS','Windows','macOS','Linux','Android TV'], methods: [], status: 'on-hold', cost: '£60 minimum credit; per-month quote pending', bandwidth: 'Unlimited advertised; 6 devices', notes: 'Prepaid minimum high; verify app and trial access.', portal: 'https://vpnshop.co.uk/vpn-reseller-program.html' },
  { id: 'xacy', name: 'Xacy', platforms: ['Managed API infrastructure'], methods: [], status: 'on-hold', cost: '$0.01/GB egress; pay-as-you-go', bandwidth: 'Metered; not flat unlimited', notes: 'Infrastructure API, not ready-made reseller consumer app.', portal: 'https://xacy.io/' },
  { id: 'protectedvpn', name: 'ProtectedVPN (Atlas)', platforms: ['Native apps — partner devices pending'], methods: [], status: 'awaiting-quote', cost: 'Starts from 1 licence; quote pending', bandwidth: 'Unlimited simultaneous connections advertised; traffic terms pending', notes: 'Reseller-first, voucher and API; verify exact costs and apps.', portal: 'https://protected.co.uk/reseller' },
  { id: 'hideme', name: 'hide.me', platforms: ['Native apps — partner devices pending'], methods: [], status: 'awaiting-quote', cost: '25% off public plans; individual account activation', bandwidth: 'Partner allowance to confirm', notes: 'No recurring platform charges; verify exact wholesale prices and partner rights.', portal: 'https://hide.me/en/reseller' },
  { id: 'vpn07', name: 'VPN07', platforms: ['Android','Windows','macOS','Linux','iOS (third-party client)'], methods: [], status: 'awaiting-quote',
    cost: 'Retail from ¥9.90/month; wholesale not confirmed', bandwidth: '60–2000 GB/month on standard paid plans',
    notes: 'Affiliate and commercial resale are separate. Do not assign personal accounts for resale.', portal: 'https://vpn07.com/en/pricing.html' },
  { id: 'windscribe', name: 'Windscribe', platforms: ['Android','iOS','Windows','macOS','Linux'], methods: [], status: 'awaiting-quote',
    cost: 'Authorized wholesale license quote pending', bandwidth: 'Partner terms pending', notes: 'Activation codes and white-label API are separate offers.', portal: 'https://windscribe.com/resellers' },
  { id: 'fastestvpn', name: 'FastestVPN', platforms: ['Android','iOS','Windows','macOS'], methods: [], status: 'awaiting-quote',
    cost: 'Partner quote pending', bandwidth: 'Partner terms pending', notes: 'Request standard reseller terms and a small test; custom app not required.', portal: 'https://fastestvpn.com/white-label-vpn' },
  { id: 'manual', name: 'Other authorized supplier', platforms: ['Confirm with supplier'], methods: ['link', 'app'], status: 'awaiting-quote',
    cost: 'Confirm before purchase', bandwidth: 'Confirm', notes: 'Existing manually sourced access; no retail account sharing.',
    portal: '' },
];

export function findSupplier(id: string | null | undefined): VpnSupplier | undefined {
  return VPN_SUPPLIERS.find((supplier) => supplier.id === id);
}
export function validSupplierMethod(id: string | null, method: AccessMethod): boolean {
  return (method === 'link' && !id) || Boolean(findSupplier(id)?.methods.includes(method));
}
export function accessLabel(method: AccessMethod | null | undefined): string {
  return method === 'app' ? 'App login (manual handoff)' : 'Subscription link';
}
