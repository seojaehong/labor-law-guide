import type { Metadata } from 'next';
import ToolShell from '@/components/tool/ToolShell';
import { SITE_URL } from '@/lib/constants';
import { publicMetadata } from '@/lib/public-metadata';
import MandateFormsClient from './MandateFormsClient';
import { BASIS, NAMES, UI } from './copy';

const url = `${SITE_URL}/tools/mandate-forms`;
export const metadata: Metadata = publicMetadata({
  title: UI.meta,
  description: UI.lead,
  keywords: Object.values(NAMES),
  alternates: { canonical: url },
  openGraph: { title: UI.meta, description: UI.lead, url, type: 'website', locale: 'ko_KR' },
});

export default function MandateFormsPage() {
  return (
    <ToolShell title={UI.title} lead={UI.lead} basis={BASIS} basisTitle={UI.basis} disclaimer={UI.privacy}>
      <MandateFormsClient />
    </ToolShell>
  );
}
