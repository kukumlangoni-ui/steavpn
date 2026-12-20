import { Globe, Users, Gauge } from 'lucide-react';

const items = [
  { icon: Globe, label: 'Servers Worldwide' },
  { icon: Users, label: 'Multi-Device Plans' },
  { icon: Gauge, label: 'High-Speed Design' },
];

export default function TrustBar() {
  return (
    <section className="py-8 md:py-10 border-y border-stea-border bg-white/50">
      <div className="mx-auto max-w-5xl px-5 md:px-8">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 md:gap-6">
          {items.map((it) => {
            const Icon = it.icon;
            return (
              <div
                key={it.label}
                className="flex items-center justify-center sm:justify-start gap-3.5 py-2 sm:py-0"
              >
                <div className="w-11 h-11 rounded-xl bg-stea-primary/10 text-stea-primary flex items-center justify-center flex-shrink-0">
                  <Icon size={20} strokeWidth={2} />
                </div>
                <div className="text-[16px] md:text-[17px] font-semibold text-stea-text-primary">
                  {it.label}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
