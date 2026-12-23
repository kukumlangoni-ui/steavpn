'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
export default function LegacyClimaxPage() {
 const router=useRouter();
 useEffect(()=>{
  const original=new URLSearchParams(window.location.search);
  const next=new URLSearchParams({supplier:'climax'});
  for(const name of ['customer','order','stock']){const value=original.get(name);if(value)next.set(name,value);}
  router.replace('/admin/supplier-operations/?'+next.toString());
 },[router]);
 return <main role="status" className="p-6">Opening supplier operations… / 正在打开供应商运营中心…</main>;
}
