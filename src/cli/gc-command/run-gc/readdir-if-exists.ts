import { Effect, FileSystem } from "effect";

/** Names in a folder, none when the folder does not exist. */
export const readdirIfExists = Effect.fnUntraced(function* (dirPath: string) {
  const fs = yield* FileSystem.FileSystem;
  return yield* fs
    .readDirectory(dirPath)
    .pipe(
      Effect.catchReason("PlatformError", "NotFound", () =>
        Effect.succeed<string[]>([]),
      ),
    );
});
