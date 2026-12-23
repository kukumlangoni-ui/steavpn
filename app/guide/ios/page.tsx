import ClientGuideLayout, { type ClientGuideData } from '@/components/guide/ClientGuideLayout';

const data: ClientGuideData = {
  slug: 'ios',
  name: 'iPhone & iPad',
  platform: 'iOS & iPadOS',
  appName: 'Clash Plus',
  appIcon: '/clients/clash-plus.webp',
  downloadLabel: 'App Store',
  downloadHref: 'https://apps.apple.com/app/clash-plus-smart-proxy-tool/id6774378761',
  intro:
    'Clash Plus is a free client for iPhone and iPad (iOS or iPadOS 16 or later). It supports subscription links and is available in supported App Store regions.',
  steps: [
    {
      title: 'Open the App Store',
      body: 'Open the App Store on your iPhone or iPad. Tap the search icon at the bottom and type "Clash Plus".',
    },
    {
      title: 'Install Clash Plus',
      body: 'Tap "Get" next to Clash Plus to download and install it. Wait for the install to finish.',
    },
    {
      title: 'Open Clash Plus',
      body: 'Find Clash Plus on your home screen and open it.',
    },
    {
      title: 'Add your subscription',
      body: 'Open subscription management and add a subscription URL. Paste the private setup link from your STEA account and confirm the import.',
    },
    {
      title: 'Activate the profile',
      body: 'Select your imported profile and use the connection control in Clash Plus.',
    },
    {
      title: 'Allow the VPN connection',
      body: 'If iOS asks to add a VPN configuration, allow it and authenticate if prompted.',
    },
    {
      title: 'You are connected',
      body: 'Check the connection status in Clash Plus and test your connection. To disconnect, return to Clash Plus and turn off the connection.',
    },
  ],
};

export default function IosGuidePage() {
  return <ClientGuideLayout data={data} />;
}
