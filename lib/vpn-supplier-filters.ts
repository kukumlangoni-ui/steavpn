// Classification for research browsing only. Does not enable supplier fulfillment.
export type Delivery = 'app' | 'link' | 'both' | 'unknown';
export type Funding = 'after-sale' | 'one-account' | 'wallet' | 'bulk' | 'provider-checkout' | 'retail' | 'metered' | 'unknown';
export type DataLimit = 'unlimited' | 'capped' | 'unknown';
export type BrowseSort = 'recommended' | 'monthly' | 'equivalent' | 'startup';
export interface Comparison {
  delivery: Delivery;
  funding: Funding;
  data: DataLimit;
  startup?: number;
  equivalent?: number;
  basis?: string;
}
export const DELIVERY_LABELS: Record<Delivery,string> = {app:'App login',link:'Subscription link',both:'App + subscription link',unknown:'Not confirmed / other'};
export const FUNDING_LABELS: Record<Funding,string> = {'after-sale':'Pay after sale (advertised)','one-account':'Individual account / licence','wallet':'Prepaid wallet first','bulk':'Bulk pack / minimum order','provider-checkout':'Provider collects payment','retail':'Retail reference only','metered':'Metered infrastructure','unknown':'Payment terms not confirmed'};
export const DATA_LABELS: Record<DataLimit,string> = {unlimited:'Unlimited advertised',capped:'Capped / metered',unknown:'Not confirmed'};
const USD=6.7083, RUB=12.3713, GBP=8.5731;
export const SUPPLIER_COMPARISON: Record<string,Comparison> = {
 sanmao:{delivery:'link',funding:'retail',data:'capped',startup:12.99,equivalent:12.99/12,basis:'Retail: ¥12.99 paid yearly; 120 GB/month; resale unverified'},
 sonnet:{delivery:'link',funding:'retail',data:'unlimited',equivalent:129/RUB,basis:'Retail from RUB 129/month; reseller quote and rights unknown'},
 climax:{delivery:'app',funding:'bulk',data:'unknown',startup:7.5*USD,equivalent:90*USD/30/12,basis:'Advertised 30-account annual pack; requires prepayment of the full pack; partner data terms unconfirmed'},
 enova:{delivery:'app',funding:'after-sale',data:'unknown',startup:0,equivalent:2.99*USD,basis:'Retail annual monthly equivalent only; wholesale quote unknown'},
 artemida:{delivery:'link',funding:'wallet',data:'unlimited',equivalent:300/RUB/3,basis:'Published 90-day, two-device partner key; verify unlimited option and wallet minimum'},
 hiddifysales:{delivery:'link',funding:'wallet',data:'unknown'},
 royalnetwork:{delivery:'link',funding:'wallet',data:'unlimited'},
 lumeraya:{delivery:'link',funding:'bulk',data:'unlimited',equivalent:1.99*USD,basis:'Retail monthly reference; 10+ activation codes with advertised 30–40% discount, conditional wholesale not confirmed'},
 lumsub:{delivery:'link',funding:'wallet',data:'capped',startup:50*USD},
 worldvpn:{delivery:'app',funding:'bulk',data:'unlimited',startup:100*USD,equivalent:USD,basis:'Wholesale PIN; 100-PIN minimum at list price'},
 vox:{delivery:'link',funding:'wallet',data:'unlimited',startup:25*USD,equivalent:1.49*USD,basis:'Advertised monthly partner rate; quote pending'},
 vpnresellers:{delivery:'both',funding:'wallet',data:'unlimited',startup:25*USD,equivalent:1.99*USD,basis:'Wholesale 1–999 active accounts, monthly-equivalent daily billing'},
 resellvpn:{delivery:'both',funding:'wallet',data:'unlimited',startup:20*USD,equivalent:17.99*USD/12,basis:'Published annual wholesale price paid upfront; wallet minimum extra'},
 vpnhood:{delivery:'app',funding:'wallet',data:'unknown',startup:200*USD,equivalent:2*USD,basis:'Monthly wholesale code; opening credit required'},
 vitamindata:{delivery:'both',funding:'wallet',data:'capped',startup:USD},
 purevpn:{delivery:'app',funding:'unknown',data:'unknown'},
 keepsolid:{delivery:'unknown',funding:'unknown',data:'unknown'},
 adguard:{delivery:'app',funding:'bulk',data:'unknown'},
 octohide:{delivery:'app',funding:'unknown',data:'unknown'},
 vpnsuper:{delivery:'app',funding:'unknown',data:'unknown'},
 vargo:{delivery:'link',funding:'provider-checkout',data:'unknown',startup:0,equivalent:1199/RUB/12,basis:'Advertised annual provider-collected price; not direct STEA checkout'},
 satzone:{delivery:'app',funding:'bulk',data:'unknown',startup:60*GBP,equivalent:6*GBP/12,basis:'Annual prepaid BASIC 10-account pack, one active device'},
 wlvpn:{delivery:'app',funding:'wallet',data:'unknown',equivalent:18*GBP/12,basis:'Annual prepaid wholesale plan'},
 symlex:{delivery:'app',funding:'unknown',data:'unlimited'},
 colitu:{delivery:'app',funding:'bulk',data:'unknown',startup:16*GBP,equivalent:1.6*GBP,basis:'Starter monthly wholesale; ten prepaid accounts'},
 vpnshop:{delivery:'app',funding:'wallet',data:'unlimited',startup:60*GBP},
 xacy:{delivery:'unknown',funding:'metered',data:'capped'},
 protectedvpn:{delivery:'app',funding:'one-account',data:'unknown'},
 hideme:{delivery:'app',funding:'one-account',data:'unknown'},
 vpn07:{delivery:'both',funding:'retail',data:'capped',startup:0,equivalent:9.90,basis:'Retail from ¥9.90/month; free affiliate enrollment, not reseller inventory'},
 windscribe:{delivery:'app',funding:'unknown',data:'unknown'},
 fastestvpn:{delivery:'app',funding:'unknown',data:'unknown'},
 vpnprous:{delivery:'app',funding:'bulk',data:'unlimited',startup:15*USD,equivalent:15*USD/50,basis:'Published 50-credit 30-day voucher/login pack; service and authorized retail sale unverified'},
 trustvpn:{delivery:'link',funding:'wallet',data:'unlimited',equivalent:1008/RUB/12,basis:'Indicative 360-day, two-device key; actual USD wallet price and deposit pending'},
 royalping:{delivery:'link',funding:'wallet',data:'capped',basis:'Metered prepaid traffic pool; not a comparable unlimited monthly price'},
 orrisvpn:{delivery:'link',funding:'unknown',data:'unknown',basis:'Future wholesale and API; not currently verified'},
 gamersvpn:{delivery:'app',funding:'bulk',data:'unlimited',startup:79.99*GBP,equivalent:79.99*GBP/100*4/12,basis:'Advertised 100-credit pack applied to 12-month plan (2 devices); current pricing unverified'},
 manual:{delivery:'both',funding:'unknown',data:'unknown'},
};
export function matchesDelivery(delivery: Delivery, selected: string) {
 return selected==='all'||selected===delivery||(delivery==='both'&&(selected==='app'||selected==='link'));
}
export function priceOrder(id: string, sort: BrowseSort, monthly?: number): number {
 const meta=SUPPLIER_COMPARISON[id];
 if(sort==='monthly')return monthly ?? Infinity;
 if(sort==='equivalent')return meta?.equivalent ?? Infinity;
 if(sort==='startup')return meta?.startup ?? Infinity;
 return 0;
}
