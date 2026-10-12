import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { ONBOARDING_STEPS, OnboardingShell } from "@/components/pawz/seller/OnboardingWizard"

export default function OnboardingOverviewPage() {
  return (
    <OnboardingShell
      step={1}
      title="Welcome to the All About Pawz marketplace"
      description="Become a verified seller in 8 steps. Each step saves as you go — you can leave and come back at any time."
    >
      <div className="space-y-4">
        <div className="rounded-md border bg-muted/40 p-4">
          <h3 className="text-sm font-semibold">What to expect</h3>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            <li>Verify your business and identity (steps 2–4)</li>
            <li>Accept the seller policies and choose your markets (steps 5–6)</li>
            <li>Set your featured placement preferences and create your first listing (steps 7–8)</li>
            <li>Our team reviews verified applications within 24–72 hours</li>
          </ul>
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between text-sm">
            <span className="font-medium">Application progress</span>
            <span className="text-muted-foreground">0 of 8 complete</span>
          </div>
          <Progress value={0} />
        </div>

        <div className="space-y-3">
          {ONBOARDING_STEPS.slice(1).map((step, i) => (
            <Card key={step.slug} className="py-4">
              <CardContent className="flex items-center gap-4 !py-0">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-sm font-semibold text-muted-foreground">
                  {i + 2}
                </span>
                <step.icon className="h-5 w-5 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <CardTitle className="text-sm">{step.label}</CardTitle>
                  <CardDescription className="truncate text-xs">{step.description}</CardDescription>
                </div>
                <Badge variant="outline">Not started</Badge>
                <Link
                  href={`/seller/onboarding/${step.slug}`}
                  className="shrink-0 text-sm font-medium text-primary hover:underline"
                >
                  Start
                </Link>
              </CardContent>
            </Card>
          ))}
        </div>

        <Link
          href="/seller/onboarding/business-verification"
          className="inline-flex items-center gap-1 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          Begin step 2 <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </OnboardingShell>
  )
}
