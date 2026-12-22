import type { Metadata } from 'next';
import {basePublicMeta} from '@/lib/seo';
export const metadata:Metadata=basePublicMeta({title:'Useful Websites — Discover Online Tools',description:'Discover useful websites and online tools by category. Search and open curated resources through STEA VPN.',path:'/websites/'});
export default function Layout({children}:{children:React.ReactNode}){return children;}
