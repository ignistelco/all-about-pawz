// Social module — public surface for the host app.
export { PLATFORM_CONFIG, type PlatformId } from "./platforms/config";
export { adapterForAccount, uiPlatformForAccount } from "./platforms/registry";
export { buildAuthorizeUrl, exchangeCode, refreshAccessToken, metaLongLived, isValidShopDomain } from "./platforms/oauth";
export { fetchIdentity, type Identity } from "./platforms/identity";
export { saveConnectedAccount } from "./platforms/connect";
export { getOperatorKeys } from "./platforms/operator-keys";
export { getCapabilities, mediaProblem } from "./platforms/capabilities";
export { CAPABILITY_MATRIX, capabilityFor } from "./platforms/capabilities-data";
export { processPost, processTarget, rollupPost, enqueuePublish, runWorker } from "./publish/engine";
export { nextSlotInstant, nextSeriesRun } from "./scheduling/time";
export { createServiceClient, requireRole, audit, type SocialActor } from "./host";
export { PublishError } from "./platforms/types";
