import { redirect } from "next/navigation";

// Every generation mode (copy, script, music and voice briefs) starts
// from the one AI studio brief; the mode is set by the brief itself.
export default function Page() {
  redirect("/ads/creatives/ai");
}
