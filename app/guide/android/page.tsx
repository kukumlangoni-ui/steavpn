import ClientGuideLayout, { type ClientGuideData } from '@/components/guide/ClientGuideLayout';

const data: ClientGuideData = {
  slug: 'android',
  name: 'Android',
  platform: 'Android',
  appName: 'FlClash',
  appIcon: '/clients/android.webp',
  downloadLabel: 'APK',
  downloadHref:
    'https://clashapp.org/en-US/clash-download/flclash-download.html#downloads-android',
  intro:
    'FlClash is a modern Clash client for Android. Download the APK directly and install it on your phone.',
  steps: [
    {
      title: 'Download the APK',
      body: 'Open the download link on your Android phone in any browser. Tap "Local Download" and make sure Android is selected at the top.',
    },
    {
      title: 'Open your downloads',
      body: 'Tap the popup details message, or open your browser downloads list, to see the APK that is downloading.',
    },
    {
      title: 'Wait for the download',
      body: 'Wait until the download finishes completely before you open the file.',
    },
    {
      title: 'Allow the installation',
      body: 'When prompted, allow your browser to install unknown apps, then confirm the installation.',
    },
    {
      title: 'Open FlClash',
      body: 'Open the app and tap "+" to add a profile.',
    },
    {
      title: 'Copy your subscription link',
      body: 'Before this step, copy the subscription link from your STEA dashboard. Then tap the "URL" button here.',
    },
    {
      title: 'Paste the link',
      body: 'After tapping the URL button you will see an empty box. Paste the subscription link into it.',
    },
    {
      title: 'Import the profile',
      body: 'Save the profile. You are now connected to the VPN.',
    },
    {
      title: 'Choose a server',
      body: 'Open the "PROX" menu to choose any server you want. You are already connected to the server you pick there.',
    },
  ],
};

export default function AndroidGuidePage() {
  return <ClientGuideLayout data={data} />;
}
