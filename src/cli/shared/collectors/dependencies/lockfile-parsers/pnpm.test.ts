import { expect, test } from "@effect/vitest";

import { parsePnpmLockfile } from "./pnpm.ts";

test("parsePnpmLockfile counts resolved packages, version-aware", () => {
  // A monorepo: React 19 in one package, React 18 in another → two resolved
  // versions of react, counted separately.
  const summary = parsePnpmLockfile(
    [
      "lockfileVersion: '9.0'",
      "",
      "importers:",
      "",
      "  .:",
      "    dependencies:",
      "      react:",
      "        specifier: ^19",
      "        version: 19.2.0",
      "    devDependencies:",
      "      typescript:",
      "        specifier: '5'",
      "        version: 5.9.0",
      "",
      "  packages/legacy:",
      "    dependencies:",
      "      react:",
      "        specifier: ^18",
      "        version: 18.3.1",
      "    optionalDependencies:",
      "      fsevents:",
      "        specifier: ^2",
      "        version: 2.3.3",
      "",
      "packages:",
      "",
      "  react@19.2.0: {}",
      "  react@18.3.1: {}",
      "  typescript@5.9.0: {}",
      "  fsevents@2.3.3: {}",
    ].join("\n"),
  );

  expect(summary).toStrictEqual({
    packageManager: "pnpm",
    lockfileVersion: "9.0",
    resolvedCount: 4,
  });
});

test("parsePnpmLockfile skips pnpm's package-manager document", () => {
  // First document manages pnpm itself; only the second is a real lockfile.
  const summary = parsePnpmLockfile(
    [
      "lockfileVersion: '9.0'",
      "",
      "importers:",
      "",
      "  .:",
      "    configDependencies: {}",
      "    packageManagerDependencies:",
      "      pnpm:",
      "        specifier: 11.15.0",
      "        version: 11.15.0",
      "",
      "packages:",
      "",
      "  pnpm@11.15.0: {}",
      "",
      "---",
      "lockfileVersion: '9.0'",
      "",
      "importers:",
      "",
      "  .:",
      "    dependencies:",
      "      lodash:",
      "        specifier: ^4",
      "        version: 4.17.21",
      "",
      "packages:",
      "",
      "  lodash@4.17.21: {}",
    ].join("\n"),
  );

  expect(summary).toStrictEqual({
    packageManager: "pnpm",
    lockfileVersion: "9.0",
    resolvedCount: 1,
  });
});

test("parsePnpmLockfile returns undefined for non-lockfile content", () => {
  expect(parsePnpmLockfile("just a string")).toBeUndefined();
});

test("parsePnpmLockfile reads a version 5 lockfile in pnpm's layout", () => {
  const summary = parsePnpmLockfile(
    [
      "lockfileVersion: 5.4",
      "",
      "specifiers:",
      "  '@babel/core': ^7.18.0",
      "  typescript: ~4.7.2",
      "",
      "devDependencies:",
      "  '@babel/core': 7.18.2",
      "  typescript: 4.7.2",
      "",
      "packages:",
      "",
      "  /@babel/code-frame/7.16.7:",
      "    resolution: {integrity: sha512-qRmjj8nj9qmLTQXXmaR1cck3UXSRMPrbsLJAasZpF+t3riI71BXed5ebIOYwQntykeZuhjsdweEc9BxH5Jc26w==}",
      "    engines: {node: '>=6.0.0'}",
      "    dependencies:",
      "      '@babel/highlight': 7.17.12",
      "    dev: true",
      "",
      "  /@babel/core/7.18.2:",
      "    resolution: {integrity: sha512-A8pri1YJiC5UnkdrWcmfZTJTV85b4UXTAfImGmCfYmax4TR9Cw8sDS0MOk++Gp2mE/BefVJ5nwy5yzqNJbP/DQ==}",
      "    engines: {node: '>=6.9.0'}",
      "    dev: true",
      "",
      "  /typescript/4.7.2:",
      "    resolution: {integrity: sha512-Mamb1iX2FDUpcTRzltPxgWMKy3fhg0TN378ylbktPGPK/99KbDtMQ4W1hwgsbPAsG3a0xKa1vmw4VKZQbkvz5A==}",
      "    engines: {node: '>=4.2.0'}",
      "    hasBin: true",
      "    dev: true",
      "",
    ].join("\n"),
  );

  expect(summary).toStrictEqual({
    packageManager: "pnpm",
    lockfileVersion: "5.4",
    resolvedCount: 3,
  });
});

test("parsePnpmLockfile reads a version 6 lockfile with peer suffixes", () => {
  const summary = parsePnpmLockfile(
    [
      "lockfileVersion: '6.0'",
      "",
      "settings:",
      "  autoInstallPeers: true",
      "  excludeLinksFromLockfile: false",
      "",
      "dependencies:",
      "  react-dom:",
      "    specifier: ^18.2.0",
      "    version: 18.2.0(react@18.2.0)",
      "",
      "packages:",
      "",
      "  /react-dom@18.2.0(react@18.2.0):",
      "    resolution: {integrity: sha512-6IMTriUmvsjHUjNtEDudZfuDQUoWXVxKHhlEGSk81n4YFS+r/Kl99wXiwlVXtPBtJenozv2P+hxDsw9eA7Xo6g==}",
      "    peerDependencies:",
      "      react: ^18.2.0",
      "    dependencies:",
      "      react: 18.2.0",
      "    dev: false",
      "",
      "  /react@18.2.0:",
      "    resolution: {integrity: sha512-/3IjMdb2L9QbBdWiW5e3P2/npwMBaU9mHCSCUzNln0ZCYbcfTsGbTJrU/kGemdH2IWmB2ioZ+zkxtmq6g09fGQ==}",
      "    engines: {node: '>=0.10.0'}",
      "    dev: false",
      "",
    ].join("\n"),
  );

  expect(summary).toStrictEqual({
    packageManager: "pnpm",
    lockfileVersion: "6.0",
    resolvedCount: 2,
  });
});

test("parsePnpmLockfile reads a lockfile saved with a byte order mark and CRLF", () => {
  const summary = parsePnpmLockfile(
    "﻿" +
      [
        "lockfileVersion: '9.0'",
        "",
        "importers:",
        "",
        "  .:",
        "    dependencies:",
        "      '@scope/a':",
        "        specifier: ^1.0.0",
        "        version: 1.0.0",
        "",
        "packages:",
        "",
        "  '@scope/a@1.0.0':",
        "    resolution: {integrity: sha512-a}",
        "",
        "snapshots:",
        "",
        "  '@scope/a@1.0.0': {}",
        "",
      ].join("\r\n"),
  );

  expect(summary).toStrictEqual({
    packageManager: "pnpm",
    lockfileVersion: "9.0",
    resolvedCount: 1,
  });
});

test("parsePnpmLockfile falls back to snapshots when packages are missing", () => {
  const summary = parsePnpmLockfile(
    [
      "lockfileVersion: '9.0'",
      "",
      "importers:",
      "",
      "  .:",
      "    dependencies:",
      "      a:",
      "        specifier: ^1.0.0",
      "        version: 1.0.0(b@2.0.0)",
      "",
      "snapshots:",
      "",
      "  a@1.0.0(b@2.0.0):",
      "    dependencies:",
      "      b: 2.0.0",
      "",
      "  b@2.0.0: {}",
      "",
    ].join("\n"),
  );

  expect(summary).toStrictEqual({
    packageManager: "pnpm",
    lockfileVersion: "9.0",
    resolvedCount: 2,
  });
});

test.each([
  { lineBreaks: "LF", lineBreak: "\n" },
  { lineBreaks: "CRLF", lineBreak: "\r\n" },
])(
  "parsePnpmLockfile reads a key too long to be written the usual way ($lineBreaks)",
  ({ lineBreak }) => {
    // pnpm's writer turns a key longer than 1024 characters into an explicit
    // one: `? key` on one line and `: value` on the next.
    const peers = Array.from(
      { length: 60 },
      (_, index) => `(@scope/peer-number-${index}@${index}.0.0)`,
    ).join("");
    const summary = parsePnpmLockfile(
      [
        "lockfileVersion: '6.0'",
        "",
        "dependencies:",
        "  a:",
        "    specifier: ^1.0.0",
        "    version: 1.0.0",
        "",
        "packages:",
        "",
        "  /a@1.0.0:",
        "    resolution: {integrity: sha512-a}",
        "    dev: false",
        "",
        `  ? /@storybook/react@7.0.0${peers}`,
        "  : resolution: {integrity: sha512-b}",
        "    engines: {node: '>=16'}",
        "    dev: false",
        "",
        "  /c@1.0.0:",
        "    resolution: {integrity: sha512-c}",
        "    dev: false",
        "",
      ].join(lineBreak),
    );

    expect(summary).toStrictEqual({
      packageManager: "pnpm",
      lockfileVersion: "6.0",
      resolvedCount: 3,
    });
  },
);

test("parsePnpmLockfile skips a lockfile with a merge conflict", () => {
  // Committed by mistake: a count from what does parse would be a wrong one.
  expect(
    parsePnpmLockfile(
      [
        "lockfileVersion: '9.0'",
        "",
        "importers:",
        "",
        "  .:",
        "    dependencies:",
        "      a:",
        "        specifier: ^1.0.0",
        "<<<<<<< HEAD",
        "        version: 1.0.0",
        "=======",
        "        version: 1.0.1",
        ">>>>>>> other",
        "",
        "packages:",
        "",
        "  a@1.0.0:",
        "    resolution: {integrity: sha512-a}",
        "",
      ].join("\n"),
    ),
  ).toBeUndefined();
});
