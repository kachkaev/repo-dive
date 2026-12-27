/** The file name of a repo path, which git spells with "/" on every platform. */
export const basenameOf = (filePath: string): string =>
  filePath.split("/").at(-1) ?? "";
