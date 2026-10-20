import { DesignChrome } from "@/components/site/design-chrome"
import { NotFoundContent } from "@/components/site/not-found-content"

// Catches URLs that match no route at all (the (site) not-found.tsx only
// covers notFound() thrown inside the public site).
export default function RootNotFound() {
  return (
    <DesignChrome>
      <NotFoundContent />
    </DesignChrome>
  )
}
