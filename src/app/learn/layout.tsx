import type { Metadata } from "next"

// /learn — the Learning Academy surface (owner directive: education voice,
// never the dead salon identity). The catalog view stays a client island;
// metadata rides this layout.
export const metadata: Metadata = {
  title: "Learning Academy — Courses for Pet Care Professionals | All About Pawz",
  description:
    "Enroll in Pawzsly U: structured courses for groomers, veterinary assistants, trainers, and pet-care professionals — plus quick explainers for everyday pet parents.",
  alternates: { canonical: "/learn" },
}

export default function LearnLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
