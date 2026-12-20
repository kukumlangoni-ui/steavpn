import DodoPayments from 'dodopayments';
import type { Env } from './env';
import { timingSafeEqualStrings } from './auth';

// Product allowlist: only these Dodo product IDs can be used to start a checkout.
export const DODO_PRODUCTS: Record<string, string> = {
  pdt_0NtRkdLOhh4CppcjmyLXS: 'Lite Monthly',
  pdt_0NtRkl9xUC9xfn1S03EHx: 'Basic Monthly',
  pdt_0NtRktJsee8iVGHhqGb8w: 'Advanced Monthly',
  pdt_0NtRjuPsXz5LEEpLFlbLB: '3 Months',
  pdt_0NtRk3mQymdgobqLMu3fi: '1 Year Pro',
  pdt_0NtRkDAMip01NKpLq1oKI: '1 Year Ultra',
  pdt_0NtRkOEXa96GfUQjuzSlu: '1 Year Enterprise',
  pdt_0NtRkVcaScqUss5ZVHNXm: 'Data Saver',
};

export class CheckoutNotConfiguredError extends Error {}

export async function createCheckoutUrl(
  env: Env,
  productId: string,
  email?: string,
): Promise<string> {
  if (!env.DODO_PAYMENTS_API_KEY) throw new CheckoutNotConfiguredError('DODO_PAYMENTS_API_KEY is not set');
  const client = new DodoPayments({
    bearerToken: env.DODO_PAYMENTS_API_KEY,
    environment: env.DODO_PAYMENTS_ENVIRONMENT === 'test_mode' ? 'test_mode' : 'live_mode',
  });
  const siteUrl = (env.SITE_URL || 'https://steavpn.stea.africa').replace(/\/+$/, '');
  const session = await client.checkoutSessions.create({
    product_cart: [{ product_id: productId, quantity: 1 }],
    customer: email ? { email } : undefined,
    return_url: `${siteUrl}/success`,
    cancel_url: `${siteUrl}/pricing/`,
  });
  if (!session?.checkout_url) throw new Error('Dodo did not return a checkout URL');
  return session.checkout_url;
}

function webhookSecretBytes(key: string): Uint8Array {
  const raw = (key.startsWith('whsec_') ? key.slice('whsec_'.length) : key)
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const binary = atob(raw);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * Dodo webhooks follow the Standard Webhooks spec:
 * headers webhook-id / webhook-timestamp / webhook-signature,
 * signature = base64(HMAC-SHA256(`${id}.${timestamp}.${rawBody}`)) prefixed with "v1,".
 */
export async function verifyDodoWebhook(
  secret: string,
  headers: Headers,
  rawBody: string,
): Promise<boolean> {
  const webhookId = headers.get('webhook-id');
  const timestamp = headers.get('webhook-timestamp');
  const signatureHeader = headers.get('webhook-signature');
  if (!webhookId || !timestamp || !signatureHeader) return false;

  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 300) return false;

  const key = await crypto.subtle.importKey(
    'raw',
    webhookSecretBytes(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const digest = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${webhookId}.${timestamp}.${rawBody}`)),
  );
  const expected = btoa(String.fromCharCode(...digest));

  return signatureHeader.split(' ').some((part) => {
    const [version, signature] = part.split(',');
    return version === 'v1' && timingSafeEqualStrings(signature || '', expected);
  });
}
