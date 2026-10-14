// ============================================================================
// Built module surfaces — the §7 modules that have a REAL scoped surface
// inside the employee portal today.
//
// GET /api/employee/modules resolves what a person is assigned; this
// registry is the other half of the truth: which of those modules
// actually have a page here. A module with no surface yet is simply
// ABSENT from the portal's doors — no placeholder door, no teaser — until
// its own build lands and adds a row here. (Sunny's phasing: surfaces
// arrive crew by crew on the one mechanism.)
//
// Labels mirror GET /api/employee/modules' twelve §7.1–7.12 labels; the
// resolution endpoint itself is untouched.
// ============================================================================

export interface BuiltModuleSurface {
  code: string;
  label: string;
  href: string;
}

export const BUILT_MODULE_SURFACES: BuiltModuleSurface[] = [
  { code: "customers", label: "Customers", href: "/employee/modules/customers" },
];

export function builtSurfaceFor(code: string): BuiltModuleSurface | undefined {
  return BUILT_MODULE_SURFACES.find((s) => s.code === code);
}
