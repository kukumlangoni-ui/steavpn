'use client';

import { useEffect, useState, useCallback } from 'react';
import { Activity, CircleDollarSign, Clock3, RefreshCw, Unplug, Wallet } from 'lucide-react';
import Link from 'next/link';
import ClimaxWorkspace from '@/components/admin/ClimaxWorkspace';
import { getSupplierActivation } from '@/lib/admin/supplier-activation';
import { VPN_SUPPLIERS } from '@/lib/vpn-suppliers';
import { useTranslation } from '@/lib/i18n/I18nProvider';
import { emptySupplierRow, type CurrencyAmount, type SupplierOperationsSnapshot } from '@/lib/admin/supplier-operations';

export default function SupplierOperations() {
  const {locale}=useTranslation();
  const tr=(en:string,zh:string)=>locale==='zh-CN'?zh:en;
  const [snapshot,setSnapshot]=useState<SupplierOperationsSnapshot|null>(null);
  const [state,setState]=useState<'loading'|'ready'|'failed'>('loading');
  const [selected,setSelected]=useState('climax');
  const [queryReady,setQueryReady]=useState(false);
  const [reference,setReference]=useState(''),[initialSlot,setInitialSlot]=useState('');
  useEffect(()=>{
    const readQuery=()=>{
      const q=new URLSearchParams(window.location.search);
      const supplier=q.get('supplier');
      setSelected(supplier==='unassigned'||VPN_SUPPLIERS.some(v=>v.id===supplier)?supplier!:'climax');
      const customer=q.get('customer'),order=q.get('order'),slot=q.get('stock');
      const id=customer||order;
      setReference(id&&/^[0-9a-zA-Z_-]{1,80}$/.test(id)?(customer?'customer:':'order:')+id:'');
      setInitialSlot(slot&&/^[a-f0-9]{64}$/.test(slot)?slot:'');
      setQueryReady(true);
    };
    readQuery();window.addEventListener('popstate',readQuery);
    return ()=>window.removeEventListener('popstate',readQuery);
  },[]);
  const chooseSupplier=(id:string)=>{
    if(id===selected)return;
    setSelected(id);setReference('');setInitialSlot('');
    const next=new URLSearchParams({supplier:id});
    window.history.replaceState(window.history.state,'','/admin/supplier-operations/?'+next.toString());
  };
  const operationalSuppliers=VPN_SUPPLIERS.filter(s=>getSupplierActivation(s.id)||s.id===selected||snapshot?.rows.some(r=>r.supplierId===s.id&&(r.orders>0||r.customers>0))||['connected','connection-failed'].includes(snapshot?.connections[s.id]?.state??''));
  const selectedProvider=VPN_SUPPLIERS.find(s=>s.id===selected);
  const activation=getSupplierActivation(selected);

  const load=useCallback(async(signal?:AbortSignal)=>{
    setState('loading');
    try {
      const response=await fetch('/api/admin/supplier-operations',{credentials:'same-origin',cache:'no-store',signal});
      if(!response.ok)throw Error('unavailable');
      const data=await response.json() as SupplierOperationsSnapshot;
      if(!Array.isArray(data.rows)||typeof data.updatedAt!=='string'||!data.connections)throw Error('unavailable');
      if(!signal?.aborted){setSnapshot(data);setState('ready');}
    } catch {if(!signal?.aborted)setState('failed');}
  },[]);
  useEffect(()=>{const controller=new AbortController();void load(controller.signal);return ()=>controller.abort();},[load]);
  const row=snapshot?.rows.find(r=>r.supplierId===(selected==='unassigned'?null:selected))||emptySupplierRow(selected==='unassigned'?null:selected);
  const totals=snapshot?.rows.reduce((v,r)=>({orders:v.orders+r.orders,paid:v.paid+r.paid,delivered:v.delivered+r.delivered,customers:v.customers+r.customers}),{orders:0,paid:0,delivered:0,customers:0});
  const unassigned=snapshot?.rows.find(r=>r.supplierId===null);
  const connection=snapshot?.connections[selected];
  const connected=connection?.state==='connected';
  const activeCurrency=(value:number,currency:string)=>new Intl.NumberFormat(locale,{style:'currency',currency}).format(value);
  const amounts=(values:CurrencyAmount[])=>values.length?values.map(item=><span key={item.currency} className="block text-lg font-bold text-white">{activeCurrency(item.amountCents/100,item.currency)} <span className="text-[11px] font-normal text-white/60">{item.ordersWithAmount} {tr('orders','笔订单')}</span></span>):<span className="text-white/65">—</span>;
  const unavailable=tr('Not available','暂无数据');
  return <>
  <section aria-labelledby="supplier-operations-heading" className="mb-5 rounded-2xl border border-orange-400/20 bg-[#151517] p-4 sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="flex items-center gap-2 text-xs font-bold text-orange-200"><Activity size={16}/>{tr('Supplier control center','供应商控制中心')}</p>
        <h2 id="supplier-operations-heading" className="mt-1 text-xl font-bold text-white">{tr('Live business records','实时业务记录')}</h2>
        <p className="mt-1 max-w-2xl text-xs leading-5 text-white/65">{tr('Internal customer and order totals, refreshed from STEA VPN. Provider accounts remain manually managed unless a verified read-only connection is configured.','客户和订单统计来自 STEA VPN 系统。除已配置并验证的只读连接外，供应商账户仍为人工管理。')}</p>
      </div>
      <button type="button" disabled={state==='loading'} onClick={()=>void load()} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-white/15 px-3 text-xs font-bold text-white/85 hover:bg-white/10 disabled:opacity-50"><RefreshCw size={15} className={state==='loading'?'animate-spin':''}/>{tr('Refresh records','刷新记录')}</button>
    </div>
    <p role="status" className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-white/60"><Clock3 size={13}/>{state==='loading'?tr('Loading records…','正在加载记录…'):state==='failed'?tr('Unable to refresh. Existing values, if shown, are from the last successful update.','刷新失败。若显示数据，则为上次成功更新的记录。'):snapshot&&<>{tr('Last updated','最后更新')}: {new Date(snapshot.updatedAt).toLocaleString(locale)}</>}</p>
    {snapshot&&<div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
      {[[tr('Recorded orders','记录订单'),totals?.orders],[tr('Paid, awaiting delivery','已付款待交付'),totals?.paid],[tr('Delivered or fulfilled','已交付或完成'),totals?.delivered],[tr('Customer records','客户记录'),totals?.customers]].map(([label,value])=><div key={label} className="min-w-0 rounded-xl border border-white/10 bg-black/25 p-3"><p className="text-[11px] text-white/60">{label}</p><p className="mt-1 text-xl font-bold text-white">{value}</p></div>)}
    </div>}
    <div className="mt-4 flex flex-wrap items-end gap-3">
      <label className="min-w-[180px] flex-1 text-xs font-semibold text-white/80">{tr('Choose supplier','选择供应商')}
        <select value={selected} onChange={e=>chooseSupplier(e.target.value)} className="mt-1.5 block min-h-11 w-full min-w-0 rounded-xl border border-white/15 bg-[#0b0b0d] px-3 text-sm text-white [color-scheme:dark]">
          {operationalSuppliers.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
          <option value="unassigned">{tr('Unassigned / unknown supplier','未分配或未知供应商')}</option>
        </select>
      </label>
      {snapshot&&<p className="max-w-xs text-xs leading-5 text-amber-200">{tr('Unassigned:','未分配：')} {unassigned?.orders??0} {tr('orders','笔订单')}, {unassigned?.customers??0} {tr('customers','位客户')}</p>}
    </div>
    <div className="mt-3 rounded-xl border border-white/10 bg-black/20 p-3">
      <h3 className="mb-2 text-base font-bold text-white">{selectedProvider?.name??tr('Unassigned records','未分配记录')}</h3>
      <div className="flex flex-wrap items-center gap-2">
        <Unplug size={16} className={connected?'text-emerald-300':'text-white/55'}/>
        <strong className="text-sm text-white">{!snapshot?tr('Connection status unavailable','连接状态暂无数据'):selected==='unassigned'?tr('No supplier assigned','未分配供应商'):connection?.state==='connection-failed'?tr('Connection failed','连接失败'):connected?tr('Connected · Balance only','已连接 · 仅余额查询'):tr('Not connected','未连接')}</strong>
        <span className="rounded-full border border-white/15 px-2 py-1 text-[10px] text-white/75">{tr('Manual fulfillment','人工交付')}</span>
      </div>
      {connected&&<p className="mt-2 text-[11px] leading-5 text-white/60">{tr('Balance checked','余额查询时间')}: {new Date(connection.checkedAt).toLocaleString(locale)}. {tr('This does not enable automatic buying or renewal.','此功能不会启用自动购买或续费。')}</p>}
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[[tr('Provider balance','供应商余额'),connected?activeCurrency(connection.balance,connection.currency):unavailable],[tr('Provider debt','供应商欠款'),unavailable],[tr('Actual expenses','实际支出'),unavailable],[tr('Actual profit','实际利润'),unavailable]].map(([label,value])=><div key={label} className="rounded-lg bg-white/[0.04] p-2.5"><p className="text-[10px] text-white/65">{label}</p><p className="mt-1 break-words text-sm font-bold text-white/85">{value}</p></div>)}
      </div>
      {snapshot&&<><div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[[tr('Assigned orders','已分配订单'),row.orders],[tr('Paid, awaiting delivery','已付款待交付'),row.paid],[tr('Delivered or fulfilled','已交付或完成'),row.delivered],[tr('Customers marked active','标记为有效的客户'),row.activeCustomers]].map(([label,value])=><div key={label} className="rounded-lg border border-white/10 p-2.5"><p className="text-[11px] text-white/65">{label}</p><p className="mt-1 text-lg font-bold text-white">{value}</p></div>)}
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-2"><div className="rounded-lg border border-white/10 p-3"><p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-white/75"><Wallet size={14}/>{tr('Paid order amounts (not delivered)','已付款订单金额（待交付）')}</p>{amounts(row.paidAmounts)}</div><div className="rounded-lg border border-white/10 p-3"><p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-white/75"><CircleDollarSign size={14}/>{tr('Delivered order amounts','已交付订单金额')}</p>{amounts(row.deliveredAmounts)}</div></div>
      <p className="mt-2 text-[11px] leading-5 text-white/60">{tr('Missing amount or currency:','缺少金额或币种：')} {row.missingAmounts} {tr('qualifying orders. Amounts are recorded order values, not payment settlements. Currencies are never combined.','笔相关订单。金额为订单记录，并非资金结算，不同币种不合并。')}</p></>}
      <p className="mt-3 text-[11px] leading-5 text-white/60">{tr('Activation and renewal event totals are not tracked separately. Delivered orders and active customer status are internal records, not live provider account activity. Expenses and profit require verified cost and settlement records.','当前没有单独记录激活和续费次数。已交付订单和有效客户状态仅为内部记录，不代表实时供应商账户状态。实际支出和利润需要已核实的成本和结算记录。')}</p>
    </div>
  </section>
  {queryReady&&selected==='climax'&&<ClimaxWorkspace key={reference+':'+initialSlot} reference={reference} initialSlot={initialSlot}/>}
  {queryReady&&selected!=='climax'&&selected!=='unassigned'&&<section aria-label={tr('Supplier actions','供应商操作')} className="mb-5 rounded-2xl border border-orange-400/20 bg-[#151517] p-4 sm:p-5">
    <h2 className="text-lg font-bold text-white">{selectedProvider?.name} · {tr('Supplier actions','供应商操作')}</h2>
    <p className="mt-2 text-sm text-white/75">{activation?.method==='link'?tr('Manage subscription links through the customer record. Verify each order and supplier access before delivery.','通过客户记录管理订阅链接。交付前核实订单及供应商访问权限。'):tr('Use existing verified access and internal customer records. Automatic purchasing or account activation is not enabled.','使用已验证的访问权限和内部客户记录。尚未启用自动购买或账户激活。')}</p>
    <div className="mt-4 flex flex-wrap gap-2"><Link href="/admin/customers/" className="rounded-lg bg-orange-400 px-4 py-2.5 text-sm font-bold text-black">{tr('Manage customers','管理客户')}</Link><Link href="/admin/orders/" className="rounded-lg border border-white/15 px-4 py-2.5 text-sm font-bold text-white">{tr('Review orders','查看订单')}</Link>{selectedProvider?.portal&&<a href={selectedProvider.portal} target="_blank" rel="noreferrer" className="rounded-lg border border-white/15 px-4 py-2.5 text-sm text-white">{tr('Supplier portal','供应商后台')} ↗</a>}</div>
  </section>}
  </>;
}
