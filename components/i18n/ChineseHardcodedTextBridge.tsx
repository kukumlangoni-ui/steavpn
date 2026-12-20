'use client';

import { useEffect } from 'react';
import { useTranslation } from '@/lib/i18n/I18nProvider';

/**
 * STEA VPN Chinese hard-coded text bridge.
 *
 * The normal STEA i18n dictionaries remain the primary translation system.
 * This bridge handles old customer-facing components that still render
 * English strings directly in JSX or data objects.
 *
 * Brand/product names intentionally remain unchanged:
 * STEA VPN, WireGuard, WhatsApp, Netflix, ChatGPT, YouTube, etc.
 */

const EXACT_ZH: Record<string, string> = {
  // ========================================================
  // GLOBAL / NAVIGATION
  // ========================================================
  Home: '首页',
  Servers: '服务器',
  Pricing: '套餐',
  Plans: '套餐',
  Guide: '教程',
  Guides: '教程',
  FAQ: '常见问题',
  Help: '帮助',
  Support: '帮助',
  Login: '登录',
  'Log in': '登录',
  Logout: '退出登录',
  Register: '注册',
  Dashboard: '控制面板',
  Download: '下载',
  Continue: '继续',
  Back: '返回',
  Close: '关闭',
  Cancel: '取消',
  Save: '保存',
  Confirm: '确认',
  Retry: '重试',
  Loading: '加载中',
  'Loading…': '加载中…',
  Connected: '已连接',
  CONNECTED: '已连接',
  Active: '已启用',
  Secure: '安全',
  'Secure connection': '安全连接',
  'Privacy-protected': '注重隐私保护',

  // ========================================================
  // HOMEPAGE HERO
  // ========================================================
  'The VPN built for': '专为以下地区打造的 VPN',
  China: '中国',
  Dubai: '迪拜',
  Japan: '日本',
  Europe: '欧洲',
  Anywhere: '全球',

  'Fast. Private. Secure.': '快速、私密、安全。',
  'Works where other VPNs may fail.':
    '在其他 VPN 可能失效的地方依然稳定工作。',

  'Get Started': '开始使用',
  'View Plans': '查看套餐',

  Singapore: '新加坡',
  Tokyo: '东京',
  Nairobi: '内罗毕',
  'New York': '纽约',

  'WireGuard Ready': 'WireGuard 已就绪',

  // ========================================================
  // HOMEPAGE SETUP SECTION
  // ========================================================
  'STEA VPN SETUP': 'STEA VPN 设置',
  'Set up STEA VPN': '设置 STEA VPN',
  'Secure access on your devices.':
    '让您的设备安全访问网络。',

  'Install the official WireGuard app, add your STEA VPN configuration, and connect in minutes.':
    '安装官方 WireGuard 应用，添加您的 STEA VPN 配置，几分钟内即可完成连接。',

  'Set up on': '设置于',
  Desktop: '电脑',
  'Get STEA VPN': '获取 STEA VPN',
  'Setup Guide': '设置指南',

  'BUILT BY STEA': '由 STEA 打造',
  'Built by STEA': '由 STEA 打造',

  // ========================================================
  // PRICING PAGE
  // ========================================================
  'Choose Your Plan': '选择您的套餐',
  'Choose your plan': '选择您的套餐',

  'Simple pricing. Upgrade or downgrade anytime.':
    '价格简单明了。随时升级或降级。',

  Monthly: '月付',
  Quarterly: '季付',
  Yearly: '年付',

  'Free Trial': '免费试用',
  Free: '免费',

  'Try STEA VPN free for 3 hours.':
    '免费试用 STEA VPN 3 小时。',

  '3-hour access': '3 小时免费使用',

  'Start Free Trial': '开始免费试用',

  'Most Popular': '最受欢迎',

  'Servers across multiple regions': '多区域服务器节点',
  '4K streaming support': '支持 4K 流媒体',

  'Perfect for everyday browsing and light streaming.':
    '适合日常浏览和轻度流媒体使用。',

  'Best value for most users with streaming and AI access.':
    '高性价比之选，适合流媒体和 AI 服务。',

  'Maximum capacity for power users and heavy streaming.':
    '适合高需求用户和重度流媒体使用。',

  // ========================================================
  // GUIDE OVERVIEW
  // ========================================================

  'Pick your device. Follow five short steps.':
    '选择您的设备，然后按照五个简单步骤完成设置。',

  Setup: '设置',

  'Scan your QR code and connect.':
    '扫描二维码并连接。',

  'Use your QR code or config file.':
    '使用二维码或配置文件完成连接。',

  'Import your config and turn it on.':
    '导入配置文件并开启 VPN。',

  'Install, import, and connect.':
    '安装、导入配置并连接。',

  'Run WireGuard with your STEA config.':
    '使用您的 STEA 配置运行 WireGuard。',

  // ========================================================
  // GUIDE SHARED UI
  // ========================================================
  'Install WireGuard': '安装 WireGuard',
  'Download WireGuard': '下载 WireGuard',

  'Official WireGuard app': 'WireGuard 官方应用',

  'Get Your STEA VPN QR/Config':
    '获取 STEA VPN 二维码/配置',

  'Get your STEA VPN QR/Config':
    '获取 STEA VPN 二维码/配置',

  'Get Your STEA VPN Config':
    '获取 STEA VPN 配置',

  'Get your STEA VPN config':
    '获取 STEA VPN 配置',

  'Get Your STEA Config':
    '获取 STEA 配置',

  'Import It': '导入配置',
  'Import Config': '导入配置',
  'Import Configuration': '导入配置',

  'Turn VPN On': '开启 VPN',
  'Turn STEA VPN On': '开启 STEA VPN',

  'Confirm Connected': '确认已连接',
  'Common Issues': '常见问题',
  Troubleshooting: '故障排除',

  Recommended: '推荐',
  'What you need': '准备事项',

  'Download Source': '下载来源',

  'Back to Setup Guide overview':
    '返回设置指南总览',

  'Back to Setup Guide Overview':
    '返回设置指南总览',

  // ========================================================
  // GUIDE HELP
  // ========================================================
  'Need Help?': '需要帮助？',

  'We respond within 24 hours — usually much faster.':
    '我们会在 24 小时内回复，通常会更快。',

  EMAIL: '邮箱',
  WECHAT: '微信',

  // WhatsApp remains brand name.

  // ========================================================
  // SUPPORT PAGE
  // ========================================================
  'Need help?': '需要帮助？',

  'We’re here.': '我们随时为您服务。',

  "We're here.": '我们随时为您服务。',

  'Contact us anytime. We reply within 24 hours.':
    '随时联系我们，我们会在 24 小时内回复。',

  'Quick Contact': '快速联系',

  Online: '在线',
  ONLINE: '在线',

  FAST: '快速',

  Email: '邮箱',
  WeChat: '微信',

  'Send email': '发送邮件',
  'Send Email': '发送邮件',

  'Copy ID': '复制 ID',

  'Contact on WhatsApp': '通过 WhatsApp 联系',

  'Fastest replies during business hours · GMT+8':
    '工作时间内回复最快 · GMT+8',

  'Send us a message': '给我们留言',

  "Tell us what you need and choose how you'd like us to reply.":
    '告诉我们您需要什么，并选择您希望我们如何回复。',

  Name: '姓名',
  Message: '消息',

  'Your name': '您的姓名',
  'How can we help you?': '我们能帮您什么？',

  'Open email draft': '打开邮件草稿',
  'Open Email Draft': '打开邮件草稿',

  'Submitting means you agree to our Privacy Policy. We never share your data.':
    '提交即表示您同意我们的隐私政策。我们绝不会分享您的数据。',

  // ========================================================
  // FAQ
  // ========================================================
  'Frequently Asked Questions': '常见问题解答',

  'Clear answers, no jargon.':
    '清晰解答，没有行话。',

  'What payment methods do you accept?':
    '支持哪些付款方式？',

  'Can I use STEA VPN on multiple devices?':
    '可以在多台设备上使用 STEA VPN 吗？',

  'Yes. Use your STEA VPN access across your phones, laptops, tablets, and routers.':
    '可以。您可以在手机、笔记本电脑、平板电脑和路由器上使用 STEA VPN，具体设备数量取决于您的套餐。',

  'How do I get my WireGuard configuration?':
    '如何获取 WireGuard 配置？',

  'After approval, your WireGuard configuration is available in your dashboard.':
    '账户审核通过后，您可以在控制面板中获取 WireGuard 配置。',

  'What server locations are available?':
    '有哪些服务器位置可用？',

  'Still have questions? Contact us':
    '还有问题？联系我们',

  'Still have questions?':
    '还有问题？',

  'Contact us': '联系我们',

  // ========================================================
  // ACCOUNT / CUSTOMER
  // ========================================================
  'Opening your account…':
    '正在打开您的账户…',

  'My Subscription': '我的订阅',
  Subscription: '订阅',

  Devices: '设备',
  Orders: '订单',
  Referrals: '推荐奖励',
  Settings: '设置',

  'Preferred language': '首选语言',

  'PAYMENT UNDER REVIEW': '付款审核中',
  'Payment under review': '付款审核中',

  'Payment Review': '付款审核',
  Approved: '已批准',
  Rejected: '已拒绝',

  // ========================================================
  // FOOTER
  // ========================================================
  'Secure, private and reliable internet access powered by STEA.':
    '由 STEA 提供支持的安全、私密且可靠的互联网访问。',

  'Built by': '开发者',

  Privacy: '隐私政策',
  Terms: '服务条款',

  'All rights reserved.':
    '保留所有权利。',

  // ========================================================
  // DOWNLOAD / GENERAL
  // ========================================================
  'Download STEA VPN': '下载 STEA VPN',
  'Download App': '下载应用',

  'Learn More': '了解更多',
  'Learn more': '了解更多',

  'Get Started Now': '立即开始',

  'Try Free': '免费试用',

  // ========================================================
  // FEATURE CARDS
  // ========================================================
  '4K Streaming Ready': '支持 4K 流媒体',
  'Servers Across Multiple Regions': '多区域服务器节点',
  'Device Allowances': '多设备支持',

  'Full speed, no throttling':
    '高速连接设计，不主动限速',

  'All available server regions':
    '所有可用服务器区域',

  'AES-256 encryption':
    'AES-256 加密',

  'Unlimited speed, no throttling':
    '不限速，全速连接',

  'Clear device allowances':
    '清晰的设备数量限制',

  // ========================================================
  // STATUS / ERRORS
  // ========================================================
  'Something went wrong. Please try again.':
    '出现问题，请重试。',

  'Network error. Please try again.':
    '网络错误，请重试。',

  Success: '成功',
  Error: '错误',
  Pending: '处理中',

  // STEA_FULL_CHINESE_CUSTOMER_PASS
  'Save 25%': '节省 25%',
  '10 GB monthly data': '每月 10 GB 流量',
  '200 GB monthly data': '每月 200 GB 流量',
  '500 GB monthly data': '每月 500 GB 流量',
  '1000 GB monthly data': '每月 1000 GB 流量',
  'Up to 1 device': '最多 1 台设备',
  'Up to 2 devices': '最多 2 台设备',
  'Up to 5 devices': '最多 5 台设备',
  'Up to 8 devices': '最多 8 台设备',
  '200GB Plan': '200GB 套餐',
  '500GB Plan': '500GB 套餐',
  '1000GB Plan': '1000GB 套餐',
  '200 GB plan': '200 GB 套餐',
  '500 GB plan': '500 GB 套餐',
  '1000 GB plan': '1000 GB 套餐',
  'Choose 200GB Plan': '选择 200GB 套餐',
  'Choose 500GB Plan': '选择 500GB 套餐',
  'Choose 1000GB Plan': '选择 1000GB 套餐',
};


function dynamicTranslate(value: string): string | null {

  // STEA_DYNAMIC_PRICING_ZH_V2
  // Covers pricing labels even if API data changes.

  let pricingMatch: RegExpMatchArray | null;

  pricingMatch = value.match(
    /^(\d+)\s*GB\s+(?:Plan|plan)$/
  );

  if (pricingMatch) {
    return `${pricingMatch[1]}GB 套餐`;
  }

  pricingMatch = value.match(
    /^Choose\s+(\d+)\s*GB\s+(?:Plan|plan)$/i
  );

  if (pricingMatch) {
    return `选择 ${pricingMatch[1]}GB 套餐`;
  }

  pricingMatch = value.match(
    /^(\d+)\s*GB\s+monthly\s+data$/i
  );

  if (pricingMatch) {
    return `每月 ${pricingMatch[1]} GB 流量`;
  }

  pricingMatch = value.match(
    /^Up\s+to\s+(\d+)\s+devices?$/i
  );

  if (pricingMatch) {
    return `最多 ${pricingMatch[1]} 台设备`;
  }

  pricingMatch = value.match(
    /^Save\s+(\d+)%$/i
  );

  if (pricingMatch) {
    return `节省 ${pricingMatch[1]}%`;
  }

  pricingMatch = value.match(
    /^Billed\s+(\S.*?)\s+per\s+year$/i
  );

  if (pricingMatch) {
    return `每年支付 ${pricingMatch[1]}`;
  }

  pricingMatch = value.match(
    /^Billed\s+(\S.*?)\s+every\s+3\s+months$/i
  );

  if (pricingMatch) {
    return `每季度支付 ${pricingMatch[1]}`;
  }

  pricingMatch = value.match(
    /^Billed\s+(\S.*?)\s+per\s+month$/i
  );

  if (pricingMatch) {
    return `每月支付 ${pricingMatch[1]}`;
  }

  if (/^\/\s*yr$/i.test(value)) {
    return '/ 年';
  }

  if (/^\/\s*(mo|month)$/i.test(value)) {
    return '/ 月';
  }

  if (/^\/\s*(qtr|quarter)$/i.test(value)) {
    return '/ 季度';
  }

  let match: RegExpMatchArray | null;

  // 200GB Plan / 500GB Plan / 1000GB Plan
  match = value.match(/^(\d+)\s*GB\s+Plan$/i);
  if (match) {
    return `${match[1]}GB 套餐`;
  }

  // 200 GB plan
  match = value.match(/^(\d+)\s*GB\s+plan$/i);
  if (match) {
    return `${match[1]} GB 套餐`;
  }

  // Choose 500GB Plan
  match = value.match(/^Choose\s+(\d+)\s*GB\s+Plan$/i);
  if (match) {
    return `选择 ${match[1]}GB 套餐`;
  }

  // Save 25%
  match = value.match(/^Save\s+(\d+)%$/i);
  if (match) {
    return `节省 ${match[1]}%`;
  }

  // Billed ¥252 per year
  match = value.match(/^Billed\s+(\S.*?)\s+per\s+year$/i);
  if (match) {
    return `每年支付 ${match[1]}`;
  }

  // Billed ¥45 per month
  match = value.match(/^Billed\s+(\S.*?)\s+per\s+month$/i);
  if (match) {
    return `每月支付 ${match[1]}`;
  }

  // Billed ¥121 every 3 months
  match = value.match(/^Billed\s+(\S.*?)\s+every\s+3\s+months$/i);
  if (match) {
    return `每季度支付 ${match[1]}`;
  }

  // 500 GB monthly data
  match = value.match(/^(\d+)\s*GB\s+monthly\s+data$/i);
  if (match) {
    return `每月 ${match[1]} GB 流量`;
  }

  // Up to 5 devices
  match = value.match(/^Up\s+to\s+(\d+)\s+devices?$/i);
  if (match) {
    return `最多 ${match[1]} 台设备`;
  }

  // Try free for N days
  match = value.match(/^Try\s+STEA\s+VPN\s+free\s+for\s+(\d+)\s+days\.?$/i);
  if (match) {
    return `免费试用 STEA VPN ${match[1]} 天。`;
  }

  // 3-hour access
  match = value.match(/^(\d+)-day\s+access$/i);
  if (match) {
    return `${match[1]} 天使用权限`;
  }

  // / yr
  if (/^\/\s*yr$/i.test(value)) {
    return '/ 年';
  }

  // / mo
  if (/^\/\s*mo$/i.test(value)) {
    return '/ 月';
  }

  // / month
  if (/^\/\s*month$/i.test(value)) {
    return '/ 月';
  }

  // / quarter
  if (/^\/\s*(quarter|qtr)$/i.test(value)) {
    return '/ 季度';
  }

  // N server locations
  match = value.match(/^(\d+\+?)\s+server\s+locations$/i);
  if (match) {
    return `${match[1]} 个服务器位置`;
  }

  return null;
}


function translateCore(value: string): string {
  if (!value) return value;

  const exact = EXACT_ZH[value];

  if (exact) {
    return exact;
  }

  const dynamic = dynamicTranslate(value);

  if (dynamic) {
    return dynamic;
  }

  return value;
}


function translatePreservingWhitespace(value: string): string {
  if (!value.trim()) return value;

  const leading = value.match(/^\s*/)?.[0] ?? '';
  const trailing = value.match(/\s*$/)?.[0] ?? '';
  const core = value.trim();

  const translated = translateCore(core);

  if (translated === core) {
    return value;
  }

  return `${leading}${translated}${trailing}`;
}


function shouldSkip(node: Node): boolean {
  const parent =
    node instanceof Element
      ? node
      : node.parentElement;

  if (!parent) return false;

  return Boolean(
    parent.closest(
      'script, style, noscript, code, pre, [data-stea-no-translate]'
    )
  );
}


function translateTextNode(node: Text): void {
  if (shouldSkip(node)) return;

  const current = node.nodeValue ?? '';

  if (!current.trim()) return;

  const next = translatePreservingWhitespace(current);

  if (next !== current) {
    node.nodeValue = next;
  }
}


const ATTRIBUTES = [
  'placeholder',
  'title',
  'aria-label',
  'alt'
] as const;


function translateElement(element: Element): void {
  if (shouldSkip(element)) return;

  for (const attribute of ATTRIBUTES) {
    const value = element.getAttribute(attribute);

    if (!value) continue;

    const next = translatePreservingWhitespace(value);

    if (next !== value) {
      element.setAttribute(attribute, next);
    }
  }
}


function translateNode(root: Node): void {
  if (root.nodeType === Node.TEXT_NODE) {
    translateTextNode(root as Text);
    return;
  }

  if (root instanceof Element) {
    translateElement(root);
  }

  const walker = document.createTreeWalker(
    root,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT
  );

  let current = walker.nextNode();

  while (current) {
    if (current.nodeType === Node.TEXT_NODE) {
      translateTextNode(current as Text);
    } else if (current instanceof Element) {
      translateElement(current);
    }

    current = walker.nextNode();
  }
}


function translateDocumentTitle(): void {
  let title = document.title;

  const replacements: Array<[RegExp, string]> = [
    [/\bSetup Guides\b/gi, '设置指南'],
    [/\bSetup Guide\b/gi, '设置指南'],
    [/\bPricing\b/gi, '套餐'],
    [/\bPlans\b/gi, '套餐'],
    [/\bServers\b/gi, '服务器'],
    [/\bSupport\b/gi, '帮助'],
    [/\bHelp\b/gi, '帮助'],
    [/\bFAQ\b/gi, '常见问题'],
    [/\bLogin\b/gi, '登录'],
    [/\bRegister\b/gi, '注册'],
    [/\bDashboard\b/gi, '控制面板'],
    [/\bDownload\b/gi, '下载'],
    [/\bGuide\b/gi, '教程'],
    [/\bAbout\b/gi, '关于我们']
  ];

  for (const [pattern, replacement] of replacements) {
    title = title.replace(pattern, replacement);
  }

  document.title = title;
}


export default function ChineseHardcodedTextBridge() {
  const { locale } = useTranslation();

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (typeof document === 'undefined') return;

    // Never interfere with admin UI.
    if (window.location.pathname.startsWith('/admin')) {
      return;
    }

    let cancelled = false;
    const timers: number[] = [];
    let frame = 0;

    const applyChinese = () => {
      if (cancelled) return;

      if (locale !== 'zh-CN') {
        document.documentElement.lang = 'en';
        return;
      }

      document.documentElement.lang = 'zh-CN';

      try {
        translateDocumentTitle();

        if (document.body) {
          translateNode(document.body);
        }
      } catch (error) {
        // Translation must NEVER be allowed to break page interaction.
        console.warn(
          '[STEA i18n] Chinese translation pass skipped:',
          error
        );
      }
    };

    /*
     * IMPORTANT:
     * Do NOT use a global MutationObserver here.
     *
     * React, Framer Motion and dynamically rendered pricing/FAQ content
     * already mutate the DOM frequently. Observing the whole document and
     * mutating it again can cause render loops, high CPU usage and frozen UI.
     *
     * A few scheduled passes are enough for legacy hard-coded strings.
     */

    frame = window.requestAnimationFrame(applyChinese);

    timers.push(
      window.setTimeout(applyChinese, 120)
    );

    timers.push(
      window.setTimeout(applyChinese, 500)
    );

    timers.push(
      window.setTimeout(applyChinese, 1200)
    );

    return () => {
      cancelled = true;

      if (frame) {
        window.cancelAnimationFrame(frame);
      }

      for (const timer of timers) {
        window.clearTimeout(timer);
      }
    };
  }, [locale]);

  return null;
}
