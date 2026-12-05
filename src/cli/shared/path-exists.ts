import { Effect, FileSystem } from "effect";

/**
 * Whether anything exists at `filePath`. Like `existsSync`, a path that cannot
 * be checked (it runs through a file, or permission is denied) answers
 * `false`, so callers keep their own "not found" message.
 */
export const pathExists = Effect.fnUntraced(function* (filePath: string) {
  const fs = yield* FileSystem.FileSystem;
  return yield* fs.exists(filePath).pipe(Effect.orElseSucceed(() => false));
});
