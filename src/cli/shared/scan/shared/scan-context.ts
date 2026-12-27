import type { Catalog } from "../../catalog.ts";
import type { Collector } from "../../collectors.ts";
import type { FilePurposes } from "../../file-purposes.ts";

/** What stays the same for the whole scan, whichever commit is collected. */
export type ScanContext = {
  readonly catalog: Catalog;
  /** The collector's cache fingerprint under the config of this scan. */
  readonly cacheKeyOf: (collector: Collector) => string;
  readonly filePurposes: FilePurposes;
  /** Collect again even what the catalog already holds. */
  readonly force: boolean;
};
