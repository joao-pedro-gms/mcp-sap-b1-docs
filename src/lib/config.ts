// Runtime configuration (all optional environment variables).

function positiveInt(value: string | undefined, fallback: number, max = Number.MAX_SAFE_INTEGER): number {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 && n <= max ? n : fallback;
}

export const CONFIG = {
  DB_PATH: process.env.DB_PATH || "dist/data/docs.sqlite",
  /** Character budget for fetched documents. */
  MAX_CONTENT_LENGTH: positiveInt(process.env.MAX_CONTENT_LENGTH, 75_000),
  EXCERPT_LENGTH_COMMUNITY: 1000,
  // Node timers overflow above 2^31-1 ms.
  SAP_HELP_TIMEOUT_MS: positiveInt(process.env.SAP_HELP_TIMEOUT_MS, 10_000, 2_147_483_647),
  SAP_COMMUNITY_TIMEOUT_MS: positiveInt(process.env.SAP_COMMUNITY_TIMEOUT_MS, 10_000, 2_147_483_647),
  /** SAP Help Portal products searched by the online leg. */
  SAP_HELP_PRODUCTS: process.env.SAP_HELP_PRODUCTS
    || "SAP_BUSINESS_ONE,SAP_BUSINESS_ONE_VERSION_FOR_SAP_HANA,SAP_BUSINESS_ONE_WEB_CLIENT",
};
