import LocalizedText from '@/components/i18n/LocalizedText';
import Link from 'next/link';
import {PLANS} from '@/lib/plan-finder';

export function generateStaticParams() {
  // Plan slugs used by the pricing page CTAs. Every slug linked from the
  // public UI MUST be listed here or `output: 'export'` fails the build.
  const plans = [
    'lite-monthly',
    'basic-monthly',
    'advanced-monthly',
    '3-months',
    'pro-yearly',
    'ultra-yearly',
    'enterprise-yearly',
    'data-saver',
    // Legacy aliases (starter ≡ 200gb, pro ≡ 500gb, ultimate ≡ 1000gb) are
    // deactivated by migration 0008 and should never surface in the public UI,
    // but we pre-render them here so any saved links / bookmarks still work.
    'starter',
    '200gb',
    'pro',
    '500gb',
    'ultimate',
    '1000gb',
  ];
  return plans.map((plan) => ({ plan }));
}

export default function CheckoutPage({params}:{params:{plan:string}}){
 const plan=PLANS.find(p=>p.id===params.plan&&p.status==='manual');
 const href=plan?`/pricing/?plan=${encodeURIComponent(plan.id)}`:'/pricing/';
 return <main className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center px-5 text-center text-white"><h1 className="text-3xl font-bold"><LocalizedText en="Continue to current plans" zh="继续查看当前套餐"/></h1><p className="mt-4 text-sm leading-6 text-white/70">{plan?<LocalizedText en={`${plan.title} is available in the current shop. Review its details and confirmed availability before paying.`} zh={`${plan.title} 当前可购买。付款前请查看套餐详情并确认可用性。`}/>:<LocalizedText en="This older plan is no longer listed. Choose an available plan in the current shop." zh="此旧套餐已下架，请选择当前可用套餐。"/>}</p><Link href={href} className="mt-6 rounded-xl bg-orange-400 px-5 py-3 font-bold text-black"><LocalizedText en="Open pricing" zh="查看价格"/></Link><Link href="/support/" className="mt-4 text-sm text-orange-200"><LocalizedText en="Contact support" zh="联系客服"/></Link></main>;
}
