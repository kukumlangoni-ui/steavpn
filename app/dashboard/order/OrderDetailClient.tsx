'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, Clock, CheckCircle2, XCircle, Shield, Upload, Copy, Check, AlertCircle } from 'lucide-react';
import Footer from '@/components/Footer';
import { masterApiFetch } from '@/lib/masterApi';
import { useTranslation } from '@/lib/i18n/I18nProvider';

interface OrderDetail {
  id: number;
  order_number: string;
  plan_name: string;
  billing_period: string;
  amount: number;
  currency: string;
  status: string;
  payment_status: string;
  created_at: string;
  admin_note: string | null;
}

interface PaymentDetail {
  id: number;
  method: string;
  payer_name: string | null;
  payment_reference: string | null;
  proof_storage_path: string | null;
  status: string;
}

export default function OrderDetailClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const orderId = searchParams?.get('id');

  const { t } = useTranslation();
  const copy = t.customerPortal;
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [payment, setPayment] = useState<PaymentDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [payerName, setPayerName] = useState('');
  const [paymentReference, setPaymentReference] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!orderId) {
      setError('Missing order ID.');
      setLoading(false);
      return;
    }

    masterApiFetch(`/api/orders/${orderId}`)
      .then(async (res) => {
        if (res.status === 401) {
          router.replace('/login');
          return;
        }
        if (!res.ok) {
          setError('Order not found or access denied.');
          return;
        }
        const json = await res.json();
        setOrder(json.order);
        setPayment(json.payment);
      })
      .catch(() => {
        setError('Failed to load order details.');
      })
      .finally(() => setLoading(false));
  }, [orderId, router]);

  const handleFileChange = (f: File | null) => {
    setFile(f);
    if (f) {
      const r = new FileReader();
      r.onload = () => setFilePreview(r.result as string);
      r.readAsDataURL(f);
    } else {
      setFilePreview(null);
    }
  };

  const copyOrderNumber = async () => {
    if (!order) return;
    try {
      await navigator.clipboard.writeText(order.order_number);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  const handlePaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order) return;
    setSubmitting(true);
    setError('');

    try {
      const payload: Record<string, unknown> = {
        payerName: payerName.trim() || null,
        paymentReference: paymentReference.trim() || null,
        method: 'manual_wechat',
        amountClaimed: Number(order.amount),
      };

      if (file && filePreview) {
        payload.proofStoragePath = filePreview;
        payload.proofOriginalName = file.name;
        payload.proofMimeType = file.type;
      }

      const res = await masterApiFetch(`/api/orders/${order.id}/payment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const json = await res.json();
        setError(json?.error || 'Payment submission failed.');
        return;
      }

      const json = await res.json();
      setOrder(json.order);
      setPayment(json.payment);
    } catch {
      setError('Payment submission failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-stea-bg-primary flex items-center justify-center">
        <div className="w-8 h-8 border-3 border-stea-primary/30 border-t-stea-primary rounded-full animate-spin" />
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="min-h-screen bg-stea-bg-primary">
        <main className="pt-12 pb-20">
          <div className="mx-auto max-w-lg px-4 text-center">
            <AlertCircle className="mx-auto text-red-500 mb-3" size={40} />
            <h1 className="text-xl font-bold text-stea-text-primary mb-2">Order Error</h1>
            <p className="text-sm text-stea-text-secondary mb-6">{error || 'Order not found.'}</p>
            <Link href="/dashboard/orders" className="px-6 py-2.5 rounded-xl bg-stea-primary text-white font-semibold text-sm">
              Back to Orders
            </Link>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  const isPending = order.status === 'pending_payment';
  const isReview = order.status === 'payment_review';
  const isApproved = order.status === 'approved';
  const isRejected = order.status === 'rejected';

  return (
    <div className="min-h-screen bg-stea-bg-primary">
      <main className="pt-8 pb-16 md:pt-12 md:pb-20">
        <div className="mx-auto max-w-4xl px-4 sm:px-6">
          <Link href="/dashboard/orders" className="inline-flex items-center gap-2 text-sm font-semibold text-stea-text-secondary hover:text-stea-primary mb-6 transition">
            <ArrowLeft size={16} /> Back to Orders
          </Link>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
            <div>
              <div className="flex items-center gap-3">
                <h1 className="text-2xl sm:text-3xl font-mono font-bold text-stea-text-primary">{order.order_number}</h1>
                <button
                  onClick={copyOrderNumber}
                  className="p-1.5 rounded-lg border border-stea-border bg-white text-stea-text-secondary hover:text-stea-primary"
                  title="Copy Order Number"
                >
                  {copied ? <Check size={14} className="text-green-600" /> : <Copy size={14} />}
                </button>
              </div>
              <p className="text-sm text-stea-text-secondary mt-1">
                {order.plan_name} · <span className="capitalize">{order.billing_period}</span> · Created {new Date(order.created_at).toLocaleString()}
              </p>
            </div>

            <div className="text-left sm:text-right">
              <span className="text-2xl font-black text-stea-text-primary">¥{order.amount}</span>
              <div className="mt-1">
                {isApproved && <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold bg-green-50 text-green-700 border border-green-200"><CheckCircle2 size={12} /> Approved</span>}
                {isReview && <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200"><Clock size={12} /> Payment Review</span>}
                {isRejected && <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold bg-red-50 text-red-600 border border-red-200"><XCircle size={12} /> Rejected</span>}
                {isPending && <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold bg-blue-50 text-blue-700 border border-blue-200"><Clock size={12} /> Awaiting Payment</span>}
              </div>
            </div>
          </div>

          {isApproved && (
            <div className="mb-8 rounded-2xl border border-green-200 bg-green-50 p-5 flex items-start gap-3 text-green-800">
              <CheckCircle2 className="mt-0.5 text-green-600 shrink-0" size={20} />
              <div>
                <p className="font-bold">Payment Verified & Order Approved!</p>
                <p className="text-xs text-green-700 mt-1">Your subscription is now ACTIVE. Your VPN access is being prepared.</p>
                <Link href="/dashboard" className="inline-block mt-3 px-4 py-1.5 rounded-lg bg-green-600 text-white text-xs font-bold hover:bg-green-700">
                  Go to Dashboard →
                </Link>
              </div>
            </div>
          )}

          {isReview && (
            <div className="mb-8 rounded-2xl border border-amber-200 bg-amber-50 p-5 flex items-start gap-3 text-amber-800">
              <Clock className="mt-0.5 text-amber-600 shrink-0" size={20} />
              <div>
                <p className="font-bold">Payment Submitted — Under Admin Review</p>
                <p className="text-xs text-amber-700 mt-1">Our team is verifying your payment submission. Approvals are typically processed within 10 minutes.</p>
              </div>
            </div>
          )}

          {isRejected && (
            <div className="mb-8 rounded-2xl border border-red-200 bg-red-50 p-5 flex items-start gap-3 text-red-800">
              <XCircle className="mt-0.5 text-red-600 shrink-0" size={20} />
              <div>
                <p className="font-bold">Payment Rejected</p>
                <p className="text-xs text-red-700 mt-1">{order.admin_note || 'The submitted payment information could not be verified.'}</p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            <div className="rounded-3xl border border-stea-border bg-white p-6 shadow-stea-sm">
              <h2 className="text-lg font-bold text-stea-text-primary mb-4 flex items-center gap-2">
                <Shield className="text-stea-primary" size={20} />
                Manual Payment Instructions
              </h2>

              <div className="rounded-2xl bg-stea-bg-secondary p-4 mb-6 text-sm text-stea-text-secondary space-y-2">
                <p><strong className="text-stea-text-primary">Payment Method:</strong> WeChat Pay / Manual Transfer</p>
                <p><strong className="text-stea-text-primary">Amount Due:</strong> <span className="font-bold text-stea-primary">¥{order.amount}</span></p>
                <p><strong className="text-stea-text-primary">Payment Note:</strong> Please include Order ID <code className="font-mono bg-white px-1.5 py-0.5 rounded border border-stea-border font-bold text-stea-text-primary">{order.order_number}</code> in the transfer remarks.</p>
              </div>

              {(isPending || isReview) && (
                <form onSubmit={handlePaymentSubmit} className="space-y-4">
                  <h3 className="text-sm font-bold text-stea-text-primary uppercase tracking-wide">
                    {payment ? 'Update Payment Information' : 'Submit Payment Proof'}
                  </h3>

                  <div>
                    <label className="block text-xs font-semibold text-stea-text-secondary mb-1">
                      {copy.payerName} (Optional)
                    </label>
                    <input
                      type="text"
                      value={payerName}
                      onChange={(e) => setPayerName(e.target.value)}
                      placeholder="e.g. John Doe"
                      className="h-10 w-full rounded-xl border border-stea-border bg-stea-bg-primary px-3 text-sm text-stea-text-primary focus:outline-none focus:border-stea-primary"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-stea-text-secondary mb-1">
                      {copy.paymentReference} (Transaction ID / Note)
                    </label>
                    <input
                      type="text"
                      value={paymentReference}
                      onChange={(e) => setPaymentReference(e.target.value)}
                      placeholder="e.g. WX202608169999"
                      className="h-10 w-full rounded-xl border border-stea-border bg-stea-bg-primary px-3 text-sm text-stea-text-primary focus:outline-none focus:border-stea-primary"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-stea-text-secondary mb-1">
                      Payment Screenshot / Receipt Image
                    </label>
                    {filePreview ? (
                      <div className="relative rounded-xl border border-stea-primary/40 p-2 bg-stea-bg-secondary">
                        <img src={filePreview} alt="Receipt preview" className="w-full h-40 object-contain rounded-lg" />
                        <button
                          type="button"
                          onClick={() => handleFileChange(null)}
                          className="absolute top-3 right-3 text-xs bg-white px-2 py-1 rounded-md border border-stea-border font-semibold text-red-500"
                        >
                          Remove
                        </button>
                      </div>
                    ) : (
                      <label className="block cursor-pointer border-2 border-dashed border-stea-border rounded-xl p-6 text-center hover:border-stea-primary/50 transition">
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="hidden"
                          onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
                        />
                        <Upload size={24} className="mx-auto text-stea-primary mb-2" />
                        <span className="text-xs font-semibold text-stea-text-primary block">Click to upload screenshot</span>
                        <span className="text-[11px] text-stea-text-light block mt-0.5">PNG, JPG, WEBP</span>
                      </label>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="h-11 w-full rounded-xl bg-stea-primary text-white text-sm font-semibold hover:bg-stea-primary-hover disabled:opacity-60 transition"
                  >
                    {submitting ? 'Submitting...' : 'Submit Payment for Verification'}
                  </button>
                </form>
              )}
            </div>

            <div className="space-y-6">
              <div className="rounded-3xl border border-stea-border bg-white p-6 shadow-stea-sm">
                <h2 className="text-lg font-bold text-stea-text-primary mb-4">Order Summary</h2>
                <div className="space-y-3 text-sm">
                  <div className="flex justify-between py-2 border-b border-stea-border-subtle">
                    <span className="text-stea-text-secondary">Plan</span>
                    <span className="font-semibold text-stea-text-primary">{order.plan_name}</span>
                  </div>
                  <div className="flex justify-between py-2 border-b border-stea-border-subtle">
                    <span className="text-stea-text-secondary">Billing Period</span>
                    <span className="font-semibold text-stea-text-primary capitalize">{order.billing_period}</span>
                  </div>
                  <div className="flex justify-between py-2 border-b border-stea-border-subtle">
                    <span className="text-stea-text-secondary">Status</span>
                    <span className="font-semibold text-stea-text-primary">{order.status.replace('_', ' ')}</span>
                  </div>
                  <div className="flex justify-between py-2 text-base font-bold">
                    <span className="text-stea-text-primary">Total Amount</span>
                    <span className="text-stea-primary">¥{order.amount}</span>
                  </div>
                </div>
              </div>

              {payment && (
                <div className="rounded-3xl border border-stea-border bg-white p-6 shadow-stea-sm">
                  <h2 className="text-lg font-bold text-stea-text-primary mb-4">Submitted Payment</h2>
                  <div className="space-y-2 text-sm text-stea-text-secondary">
                    {payment.payer_name && <p><strong>Payer:</strong> {payment.payer_name}</p>}
                    {payment.payment_reference && <p><strong>Reference:</strong> {payment.payment_reference}</p>}
                    <p><strong>Status:</strong> <span className="capitalize font-semibold text-stea-text-primary">{payment.status}</span></p>
                    {payment.proof_storage_path && (
                      <div className="mt-3">
                        <p className="text-xs font-semibold mb-1 text-stea-text-primary">Uploaded Proof:</p>
                        <img src={payment.proof_storage_path} alt="Proof" className="w-full max-h-48 object-contain rounded-xl border border-stea-border bg-stea-bg-secondary" />
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
