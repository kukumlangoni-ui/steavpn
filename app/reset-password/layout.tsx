import type { Metadata } from 'next';
import { privateMeta } from '@/lib/seo';
export const metadata:Metadata=privateMeta({title:'Reset password',description:'Recover access to your STEA VPN account.',path:'/reset-password/'});
export default function Layout({children}:{children:React.ReactNode}){return children;}
