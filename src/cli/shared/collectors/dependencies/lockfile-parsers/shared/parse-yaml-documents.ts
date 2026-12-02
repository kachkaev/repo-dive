import { Result } from "effect";
import { Yaml } from "effect/encoding";

/**
 * An explicit key and its value, as the lockfile writers lay them out: `? key`
 * on a line of its own, and `:` at the same indentation on the next one, alone
 * or followed by the value. The line break between them may be a CRLF: `.`
 * stops before either character, and so does `$`.
 */
const explicitKeyPattern = /^( *)\? (.*)\r?\n\1:(?: (.*))?$/gm;

/**
 * Rewrites explicit keys as the implicit ones the writers use for every other
 * entry. A value that started on the `:` line moves to a line of its own,
 * indented like the lines that continue it.
 */
const withImplicitKeys = (content: string): string =>
  content.replaceAll(
    explicitKeyPattern,
    (_match, indent: string, key: string, value: string | undefined) =>
      value === undefined
        ? `${indent}${key}:`
        : `${indent}${key}:\n${indent}  ${value}`,
  );

/**
 * The documents of a YAML lockfile, or undefined when it cannot be read: a
 * count from the part of a broken file that did parse would be a wrong one.
 *
 * Effect's parser covers what pnpm and Yarn write except explicit keys
 * (`? key`), which both switch to for a key longer than 1024 characters, such
 * as a package with a long list of peers or of ranges resolving to it. Those
 * are rewritten as implicit keys, which the parser reads at any length, but
 * only once the file has failed to parse as it is.
 */
export const parseYamlDocuments = (
  content: string,
): readonly unknown[] | undefined => {
  const documents = Yaml.parseAll(content);
  if (Result.isSuccess(documents)) {
    return documents.success;
  }
  const rewritten = withImplicitKeys(content);
  return rewritten === content
    ? undefined
    : Result.getOrUndefined(Yaml.parseAll(rewritten));
};
