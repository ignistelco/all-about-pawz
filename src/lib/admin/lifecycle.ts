// ============================================================================
// Admin lifecycle — 1.7 scoring + 1.8 stage auto-assign.
// Re-exports the real implementations from lifecycle-scoring.ts.
// ============================================================================
export {
  scoreLifecycle,
  scoreLifecycleBatch,
  scoreCustomer,
  suggestStage,
  type LifecycleHealth,
  type LifecycleScore,
  type CustomerScore,
} from "./lifecycle-scoring";
