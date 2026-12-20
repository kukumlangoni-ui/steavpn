'use client';

import { useTranslation } from '@/lib/i18n/I18nProvider';

interface Props {
  en: string;
  zh: string;

}

export default function LocalizedText({
  en,
  zh}: Props) {
  const { locale } = useTranslation();

  if (locale === 'zh-CN') return <>{zh}</>;

  return <>{en}</>;
}
