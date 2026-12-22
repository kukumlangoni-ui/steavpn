'use client';

import LocalizedText from '@/components/i18n/LocalizedText';
import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import PremiumAuth from '@/components/auth/PremiumAuth';
import { toSafeNextUrl } from '@/lib/safeRedirect';

function RegisterInner(){
 const params=useSearchParams();
 return <PremiumAuth mode="signup" redirectTo={toSafeNextUrl(params?.get('next'),'/dashboard/')} initialEmail={params?.get('email')??''}/>;
}
export default function RegisterPage(){
 return <Suspense fallback={<p className="p-8 text-center text-white"><LocalizedText en="Opening secure registration…" zh="正在打开安全注册页面…"/></p>}><RegisterInner/></Suspense>;
}
