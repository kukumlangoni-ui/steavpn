// Foundation only. No live adapter is enabled or called by this module.
export type ProviderId='artemida'|'resellportal'|'manual';
export type ProvisionMode='manual'|'coming-soon'|'approved';
export type PaymentProof={paymentId:string;productId:string;amountMinor:number;currency:string;verified:boolean};
export type FutureQuote={provider:ProviderId;planId:string;amountMinor:number;currency:string;deviceLimit:number;marketVerified:boolean;expiresAt:number};
export type ProviderConfig={provider:ProviderId;mode:ProvisionMode;walletCurrency:string;minimumReserveMinor:number;maxOrderMinor:number};
export type ActivationInput={config:ProviderConfig;quote:FutureQuote;payment:PaymentProof;expectedProductId:string;expectedAmountMinor:number;expectedCurrency:string;balanceMinor:number;devices:number;alreadyProvisioned:boolean;now:number};
export type ActivationDecision={ok:true;operationKey:string}|{ok:false;reason:string};
const nonNegativeInteger=(x:number)=>Number.isSafeInteger(x)&&x>=0;
export function evaluateActivation(a:ActivationInput):ActivationDecision{
 const fail=(reason:string):ActivationDecision=>({ok:false,reason});
 if(a.config.mode!=='approved'||a.config.provider==='manual')return fail('provider-disabled');
 if(a.alreadyProvisioned)return fail('already-provisioned');
 if(!a.payment.verified||!a.payment.paymentId||a.payment.productId!==a.expectedProductId||a.payment.amountMinor!==a.expectedAmountMinor||a.payment.currency!==a.expectedCurrency||!nonNegativeInteger(a.payment.amountMinor)||a.payment.amountMinor===0)return fail('payment-not-verified');
 if(a.quote.provider!==a.config.provider||a.quote.currency!==a.config.walletCurrency||!a.quote.marketVerified||!Number.isFinite(a.quote.expiresAt)||!Number.isFinite(a.now)||a.quote.expiresAt<=a.now||!Number.isInteger(a.devices)||a.devices<1||!Number.isInteger(a.quote.deviceLimit)||a.quote.deviceLimit<a.devices)return fail('incompatible-or-stale-quote');
 if(![a.quote.amountMinor,a.balanceMinor,a.config.minimumReserveMinor,a.config.maxOrderMinor].every(nonNegativeInteger)||a.quote.amountMinor===0||a.quote.amountMinor>a.config.maxOrderMinor)return fail('invalid-cost');
 if(a.balanceMinor<a.quote.amountMinor+a.config.minimumReserveMinor)return fail('insufficient-credit');
 return {ok:true,operationKey:'stea:'+a.payment.paymentId+':'+a.config.provider};
}
export interface ProviderAdapter {
 // Future adapters must keep credentials server-side and implement idempotency.
 getBalance():Promise<{amountMinor:number;currency:string}>;
 quote(planId:string,devices:number):Promise<FutureQuote>;
 activate(input:{planId:string;customerRef:string;devices:number;operationKey:string}):Promise<{providerOrderId:string;expiresAt:number;accessMethod:'app'|'link'}>;
 renew(input:{providerOrderId:string;planId:string;operationKey:string}):Promise<{expiresAt:number}>;
 disable(providerOrderId:string):Promise<void>;
}
export const DEFAULT_PROVIDER_CONFIG:Readonly<Record<ProviderId,ProvisionMode>>={manual:'manual',artemida:'coming-soon',resellportal:'coming-soon'};
