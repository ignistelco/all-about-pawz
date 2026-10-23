import { redirect } from "next/navigation";

// The library does not tag or version creatives yet — creatives are
// managed as single records in the library. Rather than simulate
// tags/versions, this route lands on the library itself.
export default function Page() {
  redirect("/ads/creatives/library");
}
