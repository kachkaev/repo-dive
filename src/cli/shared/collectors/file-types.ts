import { Effect } from "effect";

import { numberAt, recordAt } from "../../../shared/json.ts";
import type { TreeBlob } from "../git.ts";
import { extensionOf } from "../languages.ts";
import type { Collector, Fact } from "./shared/types.ts";

type FileTypeStats = {
  files: number;
  bytes: number;
};

export type FileTypesOutput = {
  readonly totalFiles: number;
  readonly totalBytes: number;
  readonly byExtension: Readonly<Record<string, FileTypeStats>>;
};

/** File count and bytes per extension across a commit's tree listing. */
export const summarizeFileTypes = (
  blobs: readonly TreeBlob[],
): FileTypesOutput => {
  let totalFiles = 0;
  let totalBytes = 0;
  const byExtension: Record<string, FileTypeStats> = {};

  for (const { filePath, sizeBytes } of blobs) {
    totalFiles += 1;
    totalBytes += sizeBytes;

    const extension = extensionOf(filePath);
    const bucket = (byExtension[extension] ??= { files: 0, bytes: 0 });
    bucket.files += 1;
    bucket.bytes += sizeBytes;
  }

  return { totalFiles, totalBytes, byExtension };
};

/**
 * File count and size per extension at this commit's tree, for every file git
 * tracks. It takes only the tree listing; the `languages` collector reads the
 * source files' blobs to count lines.
 */
export const fileTypesCollector: Collector = {
  name: "file-types",
  description: "File count and bytes per extension at each commit's tree",
  version: "1",
  strategy: "tree",
  defaultSampling: "all",
  collect: ({ listTree }) => listTree().pipe(Effect.map(summarizeFileTypes)),
  normalize: (raw) => {
    const facts: Fact[] = [];
    for (const [rawExtension, stats] of Object.entries(
      recordAt(raw, "byExtension"),
    )) {
      // Outputs collected from a quoting `ls-tree` (before the listing was
      // shared) spelled "naïve.js" with the extension `.js"`.
      const extension = rawExtension.replace(/"$/, "");
      facts.push(
        {
          metric: "files.count",
          value: numberAt(stats, "files"),
          categories: { extension },
        },
        {
          metric: "files.bytes",
          value: numberAt(stats, "bytes"),
          categories: { extension },
        },
      );
    }
    return facts;
  },
};
