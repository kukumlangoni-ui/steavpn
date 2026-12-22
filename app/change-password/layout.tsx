import type { Metadata } from 'next';
import { privateMeta } from '@/lib/seo';
export const metadata:Metadata=privateMeta({title:'Change password',description:'Manage your STEA VPN account access.',path:'/change-password/'});
export default function Layout({children}:{children:React.ReactNode}){return children;}
