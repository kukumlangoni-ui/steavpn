import LocalizedText from '@/components/i18n/LocalizedText';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Payment status — STEA VPN',
  robots: { index: false, follow: false },
};

export default function SuccessPage() {
  return (
    <div className="flex min-h-[calc(100vh-8rem)] items-center justify-center bg-[#0A0A0C] px-4 py-20 sm:px-6">
      <div className="w-full max-w-md rounded-3xl border border-white/10 bg-[#151518] p-8 text-center sm:p-10">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#E88A1E]/15">
          <CheckCircle2 size={34} strokeWidth={2} className="text-[#E88A1E]" aria-hidden />
        </div>
        <h1 className="mt-6 text-[26px] font-extrabold leading-tight tracking-tight text-white sm:text-[30px]">
          <LocalizedText en={"Check your payment status"} zh={"查看付款状态"} />
        </h1>
        <p className="mt-3 text-[14px] leading-6 text-white/55">
          <LocalizedText en={"If payment was confirmed, your order will appear in your dashboard and our team will deliver access manually. This page alone is not proof of payment."} zh={"付款确认后，订单将显示在您的控制面板中，我们的团队将人工交付访问权限。此页面本身并非付款凭证。"} />
        </p>
        <Link
          href="/dashboard/"
          className="mt-8 inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#E88A1E] text-[14px] font-bold text-white transition-colors duration-200 hover:bg-[#D07A16] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E88A1E] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0A0A0C]"
        >
          <ArrowLeft size={15} aria-hidden />
          <LocalizedText en={"Open my dashboard"} zh={"打开我的控制面板"} />
        </Link>
      </div>
    </div>
  );
}
