'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight, ShieldCheck, Smartphone, PackageCheck } from 'lucide-react';
import AdminShell from '@/components/admin/AdminShell';
import ClimaxStock from '@/components/admin/ClimaxStock';
import { useTranslation } from '@/lib/i18n/I18nProvider';

export default function ClimaxPage() {
 const {locale}=useTranslation(), tr=(en:string,zh:string)=>locale==='zh-CN'?zh:en;
 const [reference,setReference]=useState(''),[initialSlot,setInitialSlot]=useState('');
 useEffect(()=>{const q=new URLSearchParams(location.search);const customer=q.get('customer'),order=q.get('order'),slot=q.get('stock');if(slot&&/^[a-f0-9]{64}$/.test(slot))setInitialSlot(slot);const id=customer||order;if(id&&/^[0-9a-zA-Z_-]{1,80}$/.test(id))setReference((customer?'customer:':'order:')+id);},[]);
 return <AdminShell title="Climax VPN" description={tr('Android app accounts · Inventory and manual assignment','安卓应用账户 · 库存与人工分配')}>
  <section className="mb-5 rounded-2xl border border-orange-400/25 bg-[#151517] p-5">
   <span className="inline-flex items-center gap-2 rounded-full border border-orange-400/25 px-3 py-1 text-xs font-bold text-orange-300"><Smartphone size={15}/>Android · {tr('App login','应用登录')}</span>
   <h2 className="mt-3 text-xl font-bold text-white">{tr('One-month Climax accounts','Climax 一个月账户')}</h2>
   <p className="mt-2 text-sm leading-6 text-white/75">{tr('The supplier delivers individual logins. Buy only when needed. Verify each account’s actual start/expiry, data allowance and resale permission before allocating it. No recurring supplier purchases are automated.','供应商提供独立登录账户。按需购买。分配前核实账户实际开始和到期日期、流量及转售许可。不自动向供应商采购或续订。')}</p>
   <div className="mt-4 grid gap-3 sm:grid-cols-3">
    <div className="rounded-xl border border-white/10 p-3"><p className="text-xs text-white/60">{tr('Customer shop','客户商店')}</p><p className="mt-1 font-bold text-white">{tr('Request access','咨询订购')}</p><p className="mt-1 text-xs text-white/65">{tr('No payment taken until availability is confirmed.','确认可用性前不收费。')}</p></div>
    <div className="rounded-xl border border-white/10 p-3"><p className="text-xs text-white/60">{tr('Manual delivery','人工交付')}</p><p className="mt-1 font-bold text-white">{tr('Assign existing stock','分配现有库存')}</p><p className="mt-1 text-xs text-white/65">{tr('Reserve, reveal privately, record delivery.','预留、私下查看、登记交付。')}</p></div>
    <div className="rounded-xl border border-white/10 p-3"><p className="text-xs text-white/60">{tr('Automatic checkout','自动结账')}</p><p className="mt-1 font-bold text-amber-200">{tr('Not active','尚未启用')}</p><p className="mt-1 text-xs text-white/65">{tr('Requires verified saleable stock and terms.','需要确认可销售库存及条款。')}</p></div>
   </div>
   <div className="mt-4 flex flex-wrap gap-2"><Link href="/admin/customers/?new=climax" className="inline-flex items-center gap-2 rounded-lg bg-orange-400 px-4 py-2.5 text-sm font-bold text-black"><PackageCheck size={16}/>{tr('Add Climax customer','添加 Climax 客户')}<ArrowRight size={15}/></Link><Link href="/admin/orders/" className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-4 py-2.5 text-sm font-bold text-white"><ShieldCheck size={16}/>{tr('Review paid orders','查看已付款订单')}</Link><a href="https://partner.climaxvpn.com/" target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-4 py-2.5 text-sm text-white">{tr('Supplier portal','供应商后台')} ↗</a></div>
  </section>
  <ClimaxStock initialReference={reference} initialSlot={initialSlot}/>
 </AdminShell>;
}
