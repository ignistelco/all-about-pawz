import { DesignChrome } from '@/components/site/design-chrome';
import { CoursesCatalogView } from '@/components/CoursesCatalogView';

// /learn/courses — same treatment as /learn: the public course catalog
// rides the ONE global chrome.
export default function CoursesCatalogPage() {
  return (
    <DesignChrome>
      <CoursesCatalogView />
    </DesignChrome>
  );
}
