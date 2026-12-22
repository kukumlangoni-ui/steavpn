'use client';
import {useTranslation} from '@/lib/i18n/I18nProvider';
import zh from './zh-ui.json';
const table:Record<string,string>=zh;
export function adminTranslate(value:string,locale:string):string {
 if(locale!=='zh-CN')return value;
 const text=value.trim();
 // Only known UI text is translated. Provider names, records, prices, source replies,
 // credentials, URLs and user-entered notes are preserved as provided.
 if(table[text])return table[text];
 const patterns:[RegExp,(m:RegExpMatchArray)=>string][]=[
 [/^(\d+)d left$/,m=>`剩余 ${m[1]} 天`],
 [/^(\d+)d overdue$/,m=>`逾期 ${m[1]} 天`],
 [/^· (\d+)d left$/,m=>`· 剩余 ${m[1]} 天`],
 [/^· (\d+)d overdue$/,m=>`· 逾期 ${m[1]} 天`],
 [/^Reminder sent to (.+)\.$/,m=>`提醒已发送给 ${m[1]}。`],
 [/^Remembered devices revoked for (.+)\. Email verification is required next sign-in\.$/,m=>`已撤销 ${m[1]} 的记住设备，下次登录需要邮箱验证。`],
 [/^Auto-calculated from the plan \(\+(\d+) days\)\.$/,m=>`根据套餐自动计算（增加 ${m[1]} 天）。`],
 [/^(\d+(?:\.\d+)?)% before fees$/,m=>`${m[1]}%（未扣除手续费）`],
 ];
 for(const [re,format] of patterns){const m=text.match(re);if(m)return format(m);}
 return value;
}
export function useAdminT(){const {locale}=useTranslation();return (value:string)=>adminTranslate(value,locale);}
