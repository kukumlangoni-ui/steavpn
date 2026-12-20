import ClientGuideLayout, { type ClientGuideData } from '@/components/guide/ClientGuideLayout';

const data: ClientGuideData = {
  slug: 'windows',
  name: 'Windows',
  platform: 'Windows 10 & 11',
  appName: 'Clash Verge Rev',
  appIcon: '/clients/windows.webp',
  downloadLabel: 'EXE',
  downloadHref: 'https://clashapp.org/en-US/clash-download/clash-verge-rev-download.html',
  intro:
    'Clash Verge Rev is the desktop client for Windows. Download the x64 installer for most PCs, or ARM64 if you have a Windows on ARM device.',
  steps: [
    {
      title: 'Download Clash Verge Rev',
      body: 'Open the download page. Choose the "x64" installer if you have a standard Windows PC, or "ARM64" if you are not sure check Settings → System → About → System type.',
    },
    {
      title: 'Run the installer',
      body: 'Find the downloaded .exe file in your Downloads folder and double-click it. Windows may show a warning — click "More info", then "Run anyway".',
    },
    {
      title: 'Install the app',
      body: 'Follow the installer prompts. Choose the default install location and click "Install". The app will launch when finished.',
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
      body: 'Go back to "Home" in the sidebar. Click the "Tun Mode" toggle to turn on system-wide VPN. Windows will ask for permission — click "Yes".',
    },
    {
      title: 'You are connected',
      body: 'The toggle turns green and shows "Connected". All your PC traffic is now going through STEA VPN.',
    },
  ],
};

export default function WindowsGuidePage() {
  return <ClientGuideLayout data={data} />;
}
