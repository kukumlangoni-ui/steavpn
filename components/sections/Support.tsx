'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, Copy, CreditCard, ExternalLink, Mail, MessageCircle, ShieldCheck, Smartphone, Sparkles } from 'lucide-react';
import { PLANS, validPreferences, getCountryName, type Preferences } from '@/lib/plan-finder';
import { deviceLabels, durationLabels, connectionLabels, allowanceLabels } from '@/components/plan-finder/copy';
import { useTranslation } from '@/lib/i18n/I18nProvider';
import type { SectionId } from '@/lib/animations';
import { buildCatalog, type PlanControl } from '@/lib/plan-controls';

const PHONE = '8619715852043';
const PHONE_LABEL = '+86 197 1585 2043';
const WECHAT = 'ixaiah-iBoY';
const EMAIL = 'kukumlangoni@gmail.com';
type Intent = 'help' | 'compatibility' | 'payment' | 'android';
type Context = { intent: Intent; planId?: string; prefs?: Preferences; browse?:boolean };
const defaultContext: Context = { intent: 'help' };

function getContext(): Context {
  const q = new URLSearchParams(window.location.search);
  const plan = PLANS.find(p => p.id === q.get('plan') && p.status === 'manual');
  const intent: Intent = q.get('plan') === 'android-app-monthly' ? 'android'
    : plan && q.get('purchase') === 'manual' ? 'payment'
    : q.get('plan') === 'guided-match' || (plan && q.get('intent') === 'compatibility') ? 'compatibility' : 'help';
  let prefs: Preferences | undefined;
  if (intent !== 'help' && (q.get('match') === '1' || q.get('plan') === 'guided-match')) {
    try { const saved: unknown = JSON.parse(sessionStorage.getItem('stea-plan-finder') || 'null'); if (validPreferences(saved)) prefs = saved; } catch {}
  }
  return { intent, planId: plan?.id, prefs, browse:q.get('browse')==='1' };
}

export default function SupportSection(_props: { navigate?: (s: SectionId) => void }) {
  const { locale } = useTranslation();
  const tr = (en: string, zh: string) => locale === 'zh-CN' ? zh : en;
  const [context, setContext] = useState<Context>(defaultContext);
  const [controls, setControls] = useState<PlanControl[] | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    setContext(getContext());
    const controller = new AbortController();
    fetch('/api/plan-controls', { cache: 'no-store', signal: controller.signal })
      .then(r => r.ok ? r.json() : null)
      .then(data => { if (Array.isArray(data?.plans)) setControls(data.plans); })
      .catch(() => {});
    return () => controller.abort();
  }, []);
  const { intent, prefs, planId } = context;
  const basePlan = PLANS.find(p => p.id === planId);
  const currentPlan = controls ? buildCatalog(controls).find(p => p.id === planId) : undefined;
  const planName = basePlan ? tr(basePlan.title, basePlan.zhTitle) : '';
  const price = currentPlan?.priceCny != null ? '¥' + currentPlan.priceCny.toFixed(2) : null;
  const guidedSummary = prefs ? [
    getCountryName(prefs.country, locale), deviceLabels[prefs.device][locale],
    String(prefs.devices) + tr(' device(s)', ' 台设备'),
    durationLabels[prefs.duration][locale], connectionLabels[prefs.connection][locale],
    allowanceLabels[prefs.allowance][locale], prefs.budget ? tr('Budget ', '预算 ') + '¥' + prefs.budget : '',
  ].filter(Boolean).join(' · ') : '';
  const payment = intent === 'payment', compatibility = intent === 'compatibility', android = intent === 'android';
  const isPlanRequest = intent !== 'help';
  const heading = payment ? tr('Arrange your payment', '安排您的付款') : compatibility ? tr('Check your VPN compatibility', '检查 VPN 兼容性') : android ? tr('Request Android access', '咨询安卓账户') : tr('How can we help?', '我们能帮您什么？');
  const subheading = payment ? tr('Confirm your plan and ask us for the available direct payment options.', '确认您的套餐，向我们咨询可用的直接付款方式。')
    : compatibility ? tr('Share your device and destination. We’ll help confirm whether the plan suits your needs before you pay.', '告诉我们您的设备和目的地，付款前我们会帮您确认套餐是否适合。')
    : android ? tr('Tell us what you need so we can confirm account availability and device support.', '告诉我们您的需求，以便确认账户可用性和设备支持。')
    : tr('Choose the easiest way to reach STEA VPN. We’re here for setup, account and billing questions.', '选择最方便的联系方式。我们可以协助您解决设置、账户和账单问题。');
  const initialMessage = payment ? tr('Hello STEA VPN, I want to order ' + planName + (price ? ' (listed price ' + price + ')' : '') + '. Please confirm the current price, availability and direct payment method.', '您好，我想购买 ' + planName + (price ? '（标价 ' + price + '）' : '') + '。请确认最新价格、可用性和直接付款方式。')
    : compatibility ? tr('Hello STEA VPN, please check compatibility' + (planName ? ' for ' + planName : '') + ' before I purchase. Can you confirm device support and availability?', '您好，请在我购买前确认' + (planName ? ' ' + planName + ' ' : '') + '的兼容性、设备支持和可用性。')
    : android ? tr('Hello STEA VPN, I would like to request a one-month Android app login. Please confirm price, validity, data allowance and device support.', '您好，我想咨询安卓应用一个月账户。请确认价格、有效期、流量和设备支持。') : '';
  const message = draft ?? (initialMessage + (guidedSummary ? '\n' + tr('My preferences: ', '我的需求：') + guidedSummary : ''));
  const fullMessage = [message.trim(), name.trim() && tr('Name: ', '姓名：') + name.trim(), email.trim() && tr('Email: ', '邮箱：') + email.trim()].filter(Boolean).join('\n');
  const subject = payment ? tr('STEA VPN Payment Request', 'STEA VPN 付款咨询') : compatibility ? tr('STEA VPN Compatibility Request', 'STEA VPN 兼容性咨询') : android ? tr('STEA VPN Android Access', 'STEA VPN 安卓账户') : tr('STEA VPN Support', 'STEA VPN 客服');
  const whatsappUrl = 'https://wa.me/' + PHONE + (fullMessage ? '?text=' + encodeURIComponent(fullMessage) : '');
  const mailto = 'mailto:' + EMAIL + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(fullMessage);
  async function copy(text: string, label: string) {
    try { await navigator.clipboard.writeText(text); setNotice(label); }
    catch { setNotice(tr('Copy unavailable. Select the text manually.', '无法自动复制，请手动选择文字。')); }
  }
  function submit(e: FormEvent) { e.preventDefault(); if (fullMessage) window.location.href = mailto; }
  const IntentIcon = payment ? CreditCard : compatibility ? ShieldCheck : android ? Smartphone : MessageCircle;
  return <section id="support" className="stea-contact">
    <div className="stea-contact-shell">
      <div className="stea-contact-intro">
        <span className="stea-contact-kicker"><IntentIcon size={15}/>{payment ? tr('DIRECT PAYMENT', '直接付款') : compatibility ? tr('COMPATIBILITY CHECK', '兼容性检查') : android ? tr('ANDROID ACCESS', '安卓账户') : tr('SUPPORT CENTER', '客服中心')}</span>
        <h1>{heading}</h1><p>{subheading}</p>
        {isPlanRequest && <Link href={context.browse?"/pricing/?browse=1":"/pricing/?match=1"} className="stea-contact-back">{tr('Back to plans', '返回套餐')} <ArrowRight size={14}/></Link>}
      </div>
      <div className="stea-contact-grid">
        <div className="stea-contact-panel" id="contact-codes">
          <h2>{tr('Get in touch', '联系我们')}</h2>
          <p className="stea-contact-muted">{tr('Scan a contact code or open a chat.', '扫描联系二维码或打开聊天。')}</p>
          <div className="stea-contact-qr-grid">
            <article className="stea-contact-channel">
              <span className="stea-contact-channel-title"><MessageCircle size={20}/>{tr('WeChat', '微信')}</span>
              <div className="stea-contact-qr"><Image src="/contact/wechat.png" alt={tr('STEA VPN WeChat contact QR code', 'STEA VPN 微信联系二维码')} width={688} height={688} unoptimized priority /></div>
              <strong>{WECHAT}</strong><button type="button" onClick={() => copy(WECHAT, tr('WeChat ID copied.', '微信号已复制。'))}><Copy size={14}/>{tr('Copy ID', '复制微信号')}</button>
            </article>
            <article className="stea-contact-channel">
              <span className="stea-contact-channel-title"><Smartphone size={20}/>{tr('WhatsApp', 'WhatsApp')}</span>
              <div className="stea-contact-qr"><Image src="/contact/whatsapp.png" alt={tr('STEA VPN WhatsApp Business contact QR code', 'STEA VPN WhatsApp 商业账户二维码')} width={456} height={456} unoptimized priority /></div>
              <strong>{PHONE_LABEL}</strong><a href={whatsappUrl} target="_blank" rel="noopener noreferrer">{tr('Open chat', '打开聊天')} <ExternalLink size={14}/></a>
            </article>
          </div>
          <a className="stea-contact-email" href={mailto}><Mail size={22}/><span><small>{tr('EMAIL', '电子邮箱')}</small><strong>{EMAIL}</strong></span><ExternalLink size={16}/></a>
          <p className="stea-contact-muted text-xs mt-4">{tr('These are contact QR codes, not payment codes. Confirm the correct payment instructions in chat before sending money.', '这些是联系二维码，不是付款码。转账前请在聊天中确认正确付款信息。')}</p>
        </div>
        <div className="stea-contact-panel stea-contact-message">
          <h2>{payment ? tr('Your order request', '您的订购请求') : compatibility ? tr('Your compatibility request', '您的兼容性请求') : android ? tr('Your account request', '您的账户请求') : tr('Send us a message', '给我们留言')}</h2>
          {basePlan && <div className="stea-contact-plan"><ShieldCheck size={22}/><div><small>{tr('SELECTED PLAN', '已选套餐')}</small><strong>{planName}</strong></div><b>{price ?? tr('Confirm price', '确认价格')}</b></div>}
          {guidedSummary && <p className="stea-contact-muted text-xs">{guidedSummary}</p>}
          <form className="stea-contact-form" onSubmit={submit}>
            <div className="stea-contact-fields">
              <label>{tr('Name (optional)', '姓名（选填）')}<input value={name} maxLength={60} autoComplete="name" placeholder={tr('Your name', '您的姓名')} onChange={e=>setName(e.target.value)}/></label>
              <label>{tr('Email (optional)', '邮箱（选填）')}<input value={email} type="email" maxLength={254} autoComplete="email" placeholder="you@example.com" onChange={e=>setEmail(e.target.value)}/></label>
            </div>
            <label>{tr('Message', '留言')}<textarea rows={isPlanRequest ? 5 : 4} value={message} maxLength={2000} onChange={e=>setDraft(e.target.value)} placeholder={tr('Tell us what you need…', '告诉我们您的需求…')}/></label>
            <div className="stea-contact-actions">
              <button type="button" onClick={()=>copy(fullMessage, tr('Message copied. Paste it into WeChat.', '留言已复制，请粘贴到微信聊天。'))} disabled={!message.trim()}><Copy size={16}/>{tr('Copy for WeChat', '复制到微信')}</button>
              <a href={whatsappUrl} target="_blank" rel="noopener noreferrer"><MessageCircle size={17}/>{tr('Chat on WhatsApp', 'WhatsApp 聊天')}</a>
              <button type="submit" disabled={!message.trim()}><Mail size={16}/>{tr('Open email draft', '打开邮件草稿')}</button>
            </div>
            <a href="#contact-codes" className="stea-contact-scan-link">{tr('Scan the WeChat or WhatsApp contact code', '扫描微信或 WhatsApp 联系二维码')} <ArrowRight size={14}/></a>
            <div role="status" className="stea-contact-status">{notice && <><CheckCircle2 size={15}/>{notice}</>}</div>
          </form>
          <div className="stea-contact-next"><Sparkles size={18}/><div><strong>{tr('What happens next?', '下一步是什么？')}</strong><p>{payment ? tr('Send this request using your preferred contact channel. We’ll confirm the plan, availability and payment instructions. Your access is delivered after payment is confirmed.', '通过您喜欢的渠道发送此请求。我们会确认套餐、可用性和付款信息。付款确认后交付。') : compatibility || android ? tr('Send the prepared message. We’ll check availability and setup instructions before you decide whether to purchase.', '发送准备好的留言。我们会确认可用性及设置方法，之后您再决定是否购买。') : tr('Send your message in WhatsApp or email, or copy it into WeChat. You can include the plan or issue if relevant.', '通过 WhatsApp 或邮件发送留言，或复制到微信。您也可以提供相关套餐或问题。')}</p></div></div>
        </div>
      </div>
    </div>
  </section>;
}
