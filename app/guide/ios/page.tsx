import ClientGuideLayout, { type ClientGuideData } from '@/components/guide/ClientGuideLayout';

const data: ClientGuideData = {
  slug: 'ios',
  name: 'iPhone & iPad',
  platform: 'iOS & iPadOS',
  appName: 'Clash Lite',
  appIcon: '/clients/ios.webp',
  downloadLabel: 'App Store',
  downloadHref: 'https://apps.apple.com/app/clash-lite/id6478274589',
  intro:
    'Clash Lite is the recommended client for iPhone and iPad. It is available on the App Store and supports subscription links directly.',
  steps: [
    {
      title: 'Open the App Store',
      body: 'Open the App Store on your iPhone or iPad. Tap the search icon at the bottom and type "Clash Lite".',
    },
    {
      title: 'Install Clash Lite',
      body: 'Tap "Get" next to Clash Lite to download and install it. Wait for the install to finish.',
    },
    {
      title: 'Open Clash Lite',
      body: 'Find Clash Lite on your home screen and tap to open it. You will see an empty profile list.',
    },
    {
      title: 'Add your subscription',
      body: 'Tap the "+" icon at the top right of the screen. Choose "Add from URL". Paste the subscription link we sent you and tap "Save".',
    },
    {
      title: 'Activate the profile',
      body: 'Your subscription now appears in the list. Tap it once to select it. The toggle at the top turns green when connected.',
    },
    {
      title: 'Allow the VPN connection',
      body: 'iOS will ask permission to add a VPN configuration. Tap "Allow" and enter your passcode if prompted. A VPN icon appears at the top of your screen.',
    },
    {
      title: 'You are connected',
      body: 'Open Safari or any app. Your traffic is now going through STEA VPN. To disconnect, open Clash Lite and tap the toggle again.',
    },
  ],
};

export default function IosGuidePage() {
  return <ClientGuideLayout data={data} />;
}
