import ClientGuideLayout, { type ClientGuideData } from '@/components/guide/ClientGuideLayout';

const data: ClientGuideData = {
  slug: 'macos',
  name: 'Mac',
  platform: 'macOS',
  appName: 'Clash Verge Rev',
  appIcon: '/clients/macos.webp',
  downloadLabel: 'DMG',
  downloadHref:
    'https://clashapp.org/en-US/clash-download/clash-verge-rev-download.html#downloads-macos',
  intro:
    'Clash Verge Rev is the desktop client for Mac. Choose the Apple Silicon (M-series) build for modern Macs, or Intel for older Macs.',
  steps: [
    {
      title: 'Download Clash Verge Rev',
      body: 'Open the download page. Choose "Apple Silicon" if your Mac has an M-series chip, or "Intel" if it is an older Mac. Check About This Mac if unsure.',
    },
    {
      title: 'Install the app',
      body: 'Open the downloaded .dmg file and drag Clash Verge Rev into your Applications folder. Eject the disk image afterwards.',
    },
    {
      title: 'Open Clash Verge Rev',
      body: 'Open Launchpad or Finder → Applications, and click Clash Verge Rev. If macOS warns that the app is from an unidentified developer, right-click the app and choose "Open".',
    },
    {
      title: 'Go to Profiles',
      body: 'In the left sidebar, click "Profiles". This is where your subscription will appear.',
    },
    {
      title: 'Add your subscription',
      body: 'Click "New" at the top right. Choose "Import from URL". Paste the subscription link we sent you and click "Import".',
    },
    {
      title: 'Activate the profile',
      body: 'Click on your new profile in the list to activate it. The card highlights when active.',
    },
    {
      title: 'Turn on the proxy',
      body: 'Go back to "Home" in the sidebar. Click the "Tun Mode" toggle to turn on system-wide VPN. macOS will ask for your password — enter it.',
    },
    {
      title: 'You are connected',
      body: 'The toggle turns green and shows "Connected". All your Mac traffic is now going through STEA VPN.',
    },
  ],
};

export default function MacOSGuidePage() {
  return <ClientGuideLayout data={data} />;
}
