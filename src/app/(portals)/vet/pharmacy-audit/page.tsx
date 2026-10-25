import { TelemedSectionPage } from '@/components/pawz/telemed/TelemedSurface';
import { PharmacySectionNav } from '@/components/pawz/telemed/PharmacySectionNav';

export default function Page() {
  return (
    <>
      <div className="mx-auto w-full max-w-6xl px-4 pt-4 sm:px-6 sm:pt-6">
        <PharmacySectionNav />
      </div>
      <TelemedSectionPage slug="pharmacy-audit" />
    </>
  );
}
