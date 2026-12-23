// Minimal D1 typings so the worker compiles under the Next.js tsconfig
// without pulling @cloudflare/workers-types into the app program.

export interface D1ResultMeta {
  changes?: number;
}

export interface D1Result {
  success: boolean;
  meta?: D1ResultMeta;
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: boolean }>;
  run(): Promise<D1Result>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatement;
  batch(statements: D1PreparedStatement[]): Promise<D1Result[]>;
}

export interface AssetsFetcher {
  fetch(input: Request | string): Promise<Response>;
}

export interface GuideObjectMeta {
  size:number; etag:string; httpEtag:string; uploaded:Date;
}
export interface GuideMediaBucket {
  head(key:string):Promise<GuideObjectMeta|null>;
  get(key:string,options?:{range?:{offset:number;length:number}}):Promise<(GuideObjectMeta & {body:ReadableStream<Uint8Array>})|null>;
  put(key:string,value:ArrayBuffer,options:{httpMetadata:{contentType:string;cacheControl:string}}):Promise<GuideObjectMeta|null>;
  delete(key:string):Promise<void>;
}

export interface Env {
  DB: D1DatabaseLike;
  ASSETS: AssetsFetcher;
  GUIDE_MEDIA?: GuideMediaBucket;
  AUTH_SECRET: string;
  DODO_PAYMENTS_API_KEY?: string;
  DODO_PAYMENTS_ENVIRONMENT?: string;
  DODO_PAYMENTS_WEBHOOK_KEY?: string;
  STRIPE_CARD_CHECKOUT_ENABLED?: string;
  STRIPE_CARD_MODE?: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
  ADMIN_API_TOKEN?: string;
  SUPPLIER_RESEARCH_JSON?: string;
  SUPPLIER_RESEARCH_EXTRA_JSON?: string;
  CLIMAX_STOCK_JSON?: string;
  ARTEMIDA_API_KEY?: string;
  RESELLPORTAL_API_KEY?: string;
  RESELLPORTAL_API_SECRET?: string;
  STEA_PREVIEW?: string;
  STEA_STRIPE_SANDBOX?: string;
  SITE_URL?: string;
}

export interface SessionUser {
  id: string;
  email: string;
}
