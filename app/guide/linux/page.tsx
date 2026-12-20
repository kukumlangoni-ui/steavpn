import ClientGuideLayout, { type ClientGuideData } from '@/components/guide/ClientGuideLayout';

const data: ClientGuideData = {
  slug: 'linux',
  name: 'Linux',
  platform: 'Linux',
  appName: 'Clash Verge Rev',
  appIcon: '/clients/linux.webp',
  downloadLabel: 'deb / rpm / AppImage',
  downloadHref:
    'https://clashapp.org/en-US/clash-download/clash-verge-rev-download.html#downloads-linux',
  intro:
    'Clash Verge Rev is the desktop client for Linux. It is available as a .deb package for Debian and Ubuntu, an .rpm package for Fedora, and an AppImage for other distributions.',
  steps: [
    {
      title: 'Download Clash Verge Rev',
      body: 'Open the download page and choose Linux. Pick the .deb package for Debian or Ubuntu, the .rpm package for Fedora, or the AppImage for other distributions.',
    },
    {
      title: 'Install the app',
      body: 'Debian/Ubuntu: double-click the .deb file, or run sudo apt install ./clash-verge-rev_*.deb in a terminal. Fedora: run sudo dnf install ./clash-verge-rev-*.rpm. AppImage: right-click the file → Properties → Permissions → allow executing, then double-click it.',
    },
    {
      title: 'Open Clash Verge Rev',
      body: 'Open Clash Verge Rev from your applications menu, or run the AppImage file.',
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
      body: 'Go back to "Home" in the sidebar. Click the "Tun Mode" toggle to turn on system-wide VPN. Linux will ask for your administrator password — enter it.',
    },
    {
      title: 'You are connected',
      body: 'The toggle turns green and shows "Connected". All your Linux traffic is now going through STEA VPN.',
    },
  ],
};

export default function LinuxGuidePage() {
  return <ClientGuideLayout data={data} />;
}
