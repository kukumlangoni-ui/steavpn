import LocalizedText from '@/components/i18n/LocalizedText';

export default function WebsitesPage() {
  return (
    <main className="fixed inset-x-0 bottom-0 top-14 md:top-16">
      {/* Give the outer document a heading for assistive technology; the embedded directory renders the visible heading. */}
      <h1 className="sr-only"><LocalizedText en="Discover what the internet has to offer." zh="探索互联网的实用网站。" /></h1>
      <iframe
      title="STEA Websites"
      src="/sites-directory/index.html"
      className="block h-full w-full border-0 bg-black"
      allow="clipboard-write"
      />
    </main>
  );
}
