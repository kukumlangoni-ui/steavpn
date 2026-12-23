export default function WebsitesPage() {
  return (
    <main className="fixed inset-x-0 bottom-0 top-14 md:top-16">
      <iframe
      title="STEA Websites"
      src="/sites-directory/index.html"
      className="block h-full w-full border-0 bg-black"
      allow="clipboard-write"
      />
    </main>
  );
}
