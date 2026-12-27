import {
  generateBaseConfigs,
  ruleArgsForIdLength,
  ruleArgsForNoRestrictedImports,
  ruleArgsForNoRestrictedSyntax,
} from "@kachkaev/eslint-config-base";
import type { Linter } from "eslint";
import { defineConfig } from "eslint/config";
import eslintPluginBetterTailwindcss from "eslint-plugin-better-tailwindcss";
import {
  MatcherType,
  SelectorKind,
  type Selectors,
} from "eslint-plugin-better-tailwindcss/api/types";
import reactHooks from "eslint-plugin-react-hooks";

/**
 * Rules for every dashboard that styles with Tailwind. Each dashboard gets its
 * own config block with these rules, its own `entryPoint` and the selectors
 * that find its class strings.
 */
const ruleArgsForBetterTailwindcss = {
  "better-tailwindcss/enforce-consistent-class-order": "warn",
  "better-tailwindcss/enforce-consistent-important-position": "warn",
  "better-tailwindcss/enforce-consistent-variable-syntax": "warn",
  "better-tailwindcss/enforce-shorthand-classes": "warn",
  "better-tailwindcss/no-conflicting-classes": "warn",
  "better-tailwindcss/no-deprecated-classes": "warn",
  "better-tailwindcss/no-duplicate-classes": "warn",
  "better-tailwindcss/no-restricted-classes": "error",
  "better-tailwindcss/no-unknown-classes": "error",
  "better-tailwindcss/no-unnecessary-whitespace": "warn",
} satisfies Linter.RulesRecord;

/**
 * `className` and `xyzClassName` JSX attributes: a lone string, and every
 * string inside an expression (a ternary branch, a `cn(…)` argument).
 */
const selectorsForClassNameAttributes = [
  { kind: SelectorKind.Attribute, name: "^(.+C|c)lassName$" },
  {
    kind: SelectorKind.Attribute,
    name: "^(.+C|c)lassName$",
    match: [{ type: MatcherType.String }],
  },
] satisfies Selectors;

type RestrictedImportPath = {
  readonly name: string;
  readonly message: string;
  readonly importNames?: readonly string[];
  readonly allowImportNames?: readonly string[];
};

/**
 * The base config's `no-restricted-imports` plus `paths`. A later config block
 * replaces the rule's options, so every block extends the base ones.
 */
function ruleArgsForNoRestrictedImportsWith(
  paths: readonly RestrictedImportPath[],
) {
  return [
    ruleArgsForNoRestrictedImports[0],
    {
      ...ruleArgsForNoRestrictedImports[1],
      paths: [...ruleArgsForNoRestrictedImports[1].paths, ...paths],
    },
  ] satisfies Linter.RuleEntry;
}

const restrictedPathsForVitest: readonly RestrictedImportPath[] = [
  {
    name: "vitest",
    // vi.mock calls are hoisted only when vi comes from vitest itself.
    allowImportNames: ["vi"],
    message:
      "Import from @effect/vitest, which re-exports vitest and adds it.effect and layer(…). Only vi comes from vitest, so vi.mock calls are hoisted.",
  },
  {
    name: "@effect/vitest",
    importNames: ["vi"],
    message: "Import vi from vitest, so vi.mock calls are hoisted.",
  },
];

const messageForNodeFs =
  "Use FileSystem from effect, which fails with a typed PlatformError naming the path. A module that must stay synchronous (the SQLite blob cache) may disable this with a reason.";

const restrictedPathsForNodeFs = [
  "node:fs",
  "node:fs/promises",
  "fs",
  "fs/promises",
].map((name) => ({ name, message: messageForNodeFs }));

const classNamePattern = "/^(.+C|c)lassName$/";

/**
 * A `…ClassName` variable, object key or destructuring default. Keys inside
 * `cva(…)` are left out: the plugin lints its variants and compoundVariants.
 */
const classNameHolder = `:matches(VariableDeclarator[id.name=${classNamePattern}], Property[key.name=${classNamePattern}][computed=false]:not(CallExpression[callee.name="cva"] Property), AssignmentPattern[left.name=${classNamePattern}])`;

const messageForWrappingInCn =
  'Wrap the class string in `cn("…")`, so better-tailwindcss lints it.';

const messageForTemplateLiteral =
  'Replace the template literal with `cn(…)` arguments, e.g. `cn(someClassName, "…")`, so better-tailwindcss lints them and tailwind-merge resolves conflicts.';

/**
 * Keeps the React dashboard's class strings where the selectors above see
 * them, so none escapes the better-tailwindcss rules.
 */
const ruleArgsForNoRestrictedClassNameSyntax = [
  {
    selector: `${classNameHolder} > Literal[value=type(string)]:not([value=""])`,
    message: messageForWrappingInCn,
  },
  {
    selector: `${classNameHolder} > :matches(ConditionalExpression, LogicalExpression) > Literal[value=type(string)]:not([value=""])`,
    message: messageForWrappingInCn,
  },
  {
    // A `cn(…)` in a class attribute is left to the attribute rule below.
    selector: `:matches(${classNameHolder}, CallExpression[callee.name="cn"]:not(JSXAttribute[name.name=${classNamePattern}] CallExpression)) > TemplateLiteral[expressions.length>0]`,
    message: messageForTemplateLiteral,
  },
  {
    selector: `JSXAttribute[name.name=${classNamePattern}] TemplateLiteral[expressions.length>0]:not(MemberExpression[computed=true] > TemplateLiteral)`,
    message: messageForTemplateLiteral,
  },
  {
    selector: `JSXAttribute[name.name=${classNamePattern}] > JSXExpressionContainer > CallExpression[callee.name=cn][arguments.length=1][arguments.0.type=Literal]`,
    message:
      'Replace `className={cn("…")}` with `className="…"`: `cn` only earns its place when it merges several values, and the attribute is linted on its own.',
  },
];

/**
 * The Effect UI dashboard's class strings: the arguments of `.class(…)`
 * builder calls (`h.div.class("…")`) and of `Html.classNames(…)` (which `cn`
 * re-exports), and the classes imperative DOM code passes to `classList`.
 * Each takes a lone string argument, and every string inside an argument's
 * expression (a ternary branch, the right of `&&` or `??`). The plugin's
 * default selectors already cover `cn(…)`.
 */
const selectorsForClassCalls = [
  { kind: SelectorKind.Callee, name: "^(class|classNames)$" },
  {
    kind: SelectorKind.Callee,
    name: "^(class|classNames)$",
    match: [{ type: MatcherType.String }],
  },
  {
    kind: SelectorKind.Callee,
    path: String.raw`^(.+\.)?classList\.(add|contains|remove|replace|toggle)$`,
    match: [{ type: MatcherType.String }],
  },
] satisfies Selectors;

const classPattern = "/^(.+C|c)lass$/";

/**
 * A `class` / `…Class` variable or property, as declared, assigned or keyed
 * in an object literal (quoted or not), or a destructuring default.
 */
const classHolder = `:matches(VariableDeclarator[id.name=${classPattern}], AssignmentExpression:matches([left.name=${classPattern}], [left.property.name=${classPattern}]), Property:matches([key.name=${classPattern}], [key.value=${classPattern}])[computed=false], AssignmentPattern[left.name=${classPattern}])`;

/**
 * The nodes between a class holder and a string that still make the string
 * its value: a ternary branch, either side of `&&`, `||` or `??`, an `as` or
 * `satisfies` cast, a lookup table's value, a destructuring default.
 */
const classValueWrapper =
  ":matches(ConditionalExpression, LogicalExpression, TSAsExpression, TSSatisfiesExpression, ObjectExpression, Property, AssignmentPattern)";

/** A class string held by a class holder, at any depth of value wrappers. */
function heldClassString(node: string) {
  return `${classHolder} ${node}:not(.test, .key):not(${classHolder} :not(${classValueWrapper}) ${node})`;
}

/** A `.class(…)` builder call. */
const classCall =
  'CallExpression[callee.type="MemberExpression"][callee.property.name="class"]';

/**
 * Keeps the Effect UI dashboard's class strings where the selectors above see
 * them, so none escapes the better-tailwindcss rules.
 */
const ruleArgsForNoRestrictedClassSyntax = [
  {
    selector: heldClassString('Literal[value=type(string)]:not([value=""])'),
    message: messageForWrappingInCn,
  },
  {
    selector: heldClassString("TemplateLiteral[expressions.length>0]"),
    message:
      'Replace the template literal with `cn(…)` arguments, e.g. `cn(someClass, "…")`, so better-tailwindcss lints them.',
  },
  {
    // A `cn(…)` in `.class(…)` arguments is left to the rules below.
    selector: `CallExpression[callee.name="cn"]:not(${classCall} > CallExpression.arguments, ${classCall} > .arguments CallExpression) > TemplateLiteral[expressions.length>0]`,
    message:
      'Replace the template literal with `cn(…)` arguments, e.g. `cn(someClass, "…")`, so better-tailwindcss lints them.',
  },
  {
    // A `cn(…)` value is linted, as in `Locator.attr("class", cn("…"))`,
    // which finds an element by its classes. `undefined` clears them.
    selector:
      'CallExpression:matches([callee.property.name="attr"], [callee.property.name="setAttribute"])[arguments.0.value="class"]:not([arguments.1.callee.name="cn"], [arguments.1.type="Identifier"][arguments.1.name="undefined"])',
    message:
      "Set classes with `.class(…)`, or wrap the value in `cn(…)`, so better-tailwindcss lints them.",
  },
  {
    selector:
      'AssignmentExpression > MemberExpression.left[property.name="className"]',
    message:
      "Set classes with `.class(…)`, or with `classList` in imperative DOM code, so better-tailwindcss lints them.",
  },
  {
    // Only in the arguments: a `.key(…)` earlier in the chain is the callee.
    selector: `TemplateLiteral[expressions.length>0]:matches(${classCall} > .arguments, ${classCall} > .arguments *):not(MemberExpression[computed=true] > TemplateLiteral)`,
    message:
      'Replace the template literal with separate arguments, e.g. `.class(someClass, "…")`, so better-tailwindcss lints them.',
  },
  {
    selector: `${classCall} > CallExpression[callee.name="cn"]`,
    message:
      "Pass the classes to `.class(…)` directly: it joins its arguments as `cn` does, and its strings are linted on their own.",
  },
];

export default defineConfig([
  generateBaseConfigs({ tsconfigRootDir: import.meta.dirname }),

  {
    ignores: [".claude/**", ".husky/**", "dist/**"],
  },

  {
    // The dashboard build relies on React Compiler for memoization, and a
    // component that breaks the Rules of React silently bails out of it
    // instead of failing the build. These rules are the compiler's own
    // analysis surfaced at lint time, so a bail-out is caught while editing
    // rather than as an unexplained re-render later.
    ...reactHooks.configs.flat.recommended,
    files: ["dashboard-react/**/*.ts", "dashboard-react/**/*.tsx"],
  },

  {
    files: ["dashboard-react/**/*.ts", "dashboard-react/**/*.tsx"],
    rules: {
      "@typescript-eslint/consistent-type-assertions": "off", // The fetched dashboard.json crosses a trusted local boundary; a single cast beats hand-validating every series.
      "@typescript-eslint/explicit-module-boundary-types": "off", // React components and hooks are fine with inferred return types.
      "func-style": "off", // Small local helpers read naturally as const arrows next to component bodies.
      "import/no-default-export": "off", // Vite config files must default-export.
      "import/no-extraneous-dependencies": "off", // The dashboard is bundled by Vite, so its packages live in devDependencies by design.
      "unicorn/no-array-callback-reference": "off", // Passing named pure helpers to map/filter is idiomatic in the chart-shaping code.
    },
  },

  {
    // Every Tailwind class value in the React dashboard is linted: the
    // `className` / `xyzClassName` JSX attributes (on top of the plugin's
    // default selectors, which already cover `cn(…)` and `cva(…)`), and any
    // other class string once it is wrapped in `cn("…")`.
    files: ["dashboard-react/src/**/*.ts", "dashboard-react/src/**/*.tsx"],
    plugins: { "better-tailwindcss": eslintPluginBetterTailwindcss },
    settings: {
      "better-tailwindcss": {
        entryPoint: `${import.meta.dirname}/dashboard-react/src/styles.css`,
        selectors: { extends: selectorsForClassNameAttributes },
      },
    },
    rules: {
      ...ruleArgsForBetterTailwindcss,
      "no-restricted-syntax": [
        ...ruleArgsForNoRestrictedSyntax,
        ...ruleArgsForNoRestrictedClassNameSyntax,
      ],
    },
  },

  {
    // Every Tailwind class value in the Effect UI dashboard is linted: the
    // arguments of `.class(…)` builder calls, `Html.classNames(…)` and
    // `classList` methods, and any other class string once it is wrapped in
    // `cn("…")`. The `lucide` and `visx-*` classes are
    // the markers the React dashboard's icons and visx marks render, copied
    // for the same DOM; no stylesheet defines them.
    files: ["dashboard/src/**/*.ts"],
    plugins: { "better-tailwindcss": eslintPluginBetterTailwindcss },
    settings: {
      "better-tailwindcss": {
        entryPoint: `${import.meta.dirname}/dashboard/src/styles.css`,
        selectors: { extends: selectorsForClassCalls },
      },
    },
    rules: {
      ...ruleArgsForBetterTailwindcss,
      "better-tailwindcss/no-unknown-classes": [
        "error",
        {
          ignore: [
            "^lucide$",
            // cspell:ignore linepath -- the class visx gives its LinePath
            "^visx-(group|rows|line|linepath|axis|axis-(tick|left|bottom|line))$",
          ],
        },
      ],
      "no-restricted-syntax": [
        ...ruleArgsForNoRestrictedSyntax,
        ...ruleArgsForNoRestrictedClassSyntax,
      ],
    },
  },

  {
    // The two dashboards know nothing of each other, so either folder can be
    // deleted on its own (see dashboard/README.md).
    files: [
      "dashboard-react/**/*.ts",
      "dashboard-react/**/*.tsx",
      "dashboard/**/*.ts",
    ],
    rules: {
      "import/no-restricted-paths": [
        "error",
        {
          zones: [
            {
              target: "./dashboard-react",
              from: "./dashboard",
              message:
                "The React dashboard must not depend on the Effect UI port.",
            },
            {
              target: "./dashboard",
              from: "./dashboard-react",
              message:
                "The Effect UI port copies what it needs from the React dashboard instead of importing it.",
            },
          ],
        },
      ],
    },
  },

  {
    files: [
      "dashboard/src/data.ts",
      "dashboard/src/app/shared/category-colors.test.ts",
      "dashboard/src/app/shared/measure-width.test.ts",
    ],
    rules: {
      "@typescript-eslint/consistent-type-assertions": "off", // The fetched dashboard.json crosses a trusted local boundary (data.ts), the copied category-colors test reads its fixtures the same way, and the ResizeObserver stand-in builds a partial entry.
    },
  },

  {
    files: ["dashboard/**/*.ts"],
    rules: {
      "@typescript-eslint/explicit-module-boundary-types": "off", // Effect UI components and view functions infer large builder and component types; repeating them adds noise.
      "func-style": "off", // View functions are const arrows, as Effect UI's own docs write them.
      "id-length": [
        ruleArgsForIdLength[0],
        {
          ...ruleArgsForIdLength[1],
          // The one-letter names Effect UI fixes: `h` for view builders, `$`
          // in update handlers, `p` in headless components' parts and `s` for
          // a Story or Scene.
          exceptions: [
            ...ruleArgsForIdLength[1].exceptions,
            "h",
            "$",
            "p",
            "s",
          ],
        },
      ],
      "import/no-default-export": "off", // Vite config files must default-export.
      "import/no-extraneous-dependencies": "off", // The dashboard is bundled by Vite, so its packages live in devDependencies by design.
      "unicorn/no-array-callback-reference": "off", // Passing named pure helpers to map/filter is idiomatic in the chart-shaping code.
    },
  },

  {
    // Rules added in eslint-plugin-unicorn v65–v74 (via @kachkaev/eslint-config-base v2) that this
    // codebase does not adopt yet. Each is up for review in https://github.com/kachkaev/repo-dive/issues/212.
    rules: {
      // Names like `dryRun` or `value` are part of the CLI's and components' public shape.
      "unicorn/consistent-boolean-name": "off",
      // Effect programs and CLI wiring are naturally deeply nested pipe/gen calls.
      "unicorn/max-nested-calls": "off",
      // `continue` in a nested loop reads fine here; extracting functions for it adds noise.
      "unicorn/no-break-in-nested-loop": "off",
      // Flags booleans such as `removeStale` and prepared statements such as `deleteNamespace`; the names are clear in context.
      "unicorn/no-non-function-verb-prefix": "off",
      // Iterating over `map.entries()` or a filtered array inline is idiomatic here.
      "unicorn/no-unreadable-for-of-expression": "off",
      // Single-line `/** … */` doc comments are the norm here; rewriting them into three-line blocks is churn without benefit.
      "unicorn/single-line-block-comment-style": "off",
      // Type-unaware: it also flags string arrays, where the default sort is what we want.
      "unicorn/require-array-sort-compare": "off",
    },
  },

  {
    files: ["examples/*/repo-dive.config.ts"],
    rules: {
      "import/no-default-export": "off", // repo-dive reads the config from the file's default export.
    },
  },

  {
    files: ["scripts/**/*.ts"],
    rules: {
      "@typescript-eslint/consistent-type-assertions": "off", // `npm pack --json` and the size baseline we wrote ourselves cross a trusted local boundary; a cast beats hand-validating tool output.
    },
  },

  {
    files: ["src/**/*.ts"],
    rules: {
      // Effect-heavy APIs infer large Effect<Success, Error, Requirements> signatures; repeating them adds noise.
      "@typescript-eslint/explicit-module-boundary-types": "off",
      // The CLI is bundled by Vite with only Node.js builtins external, so its packages live in devDependencies by design; src/config.ts, the one file shipped unbundled, has no imports.
      "import/no-extraneous-dependencies": "off",
      // Effect code is typically composed from const-bound helpers that are easy to pass around and pipe.
      "func-style": "off",
      // False positive for Effect.forEach(iterable, effect), which is not Array#forEach(callback, thisArg).
      "unicorn/no-array-callback-reference": "off",
      // False positive for Effect.forEach(iterable, effect), which reuses array method names with different argument positions.
      "unicorn/no-array-method-this-argument": "off",
    },
  },

  {
    files: ["src/**/*.ts", "tests/**/*.ts", "dashboard/**/*.ts"],
    rules: {
      "no-restricted-imports": ruleArgsForNoRestrictedImportsWith(
        restrictedPathsForVitest,
      ),
    },
  },

  {
    files: ["src/**/*.ts"],
    ignores: ["**/*.test.ts"],
    rules: {
      "no-restricted-imports": ruleArgsForNoRestrictedImportsWith([
        ...restrictedPathsForVitest,
        ...restrictedPathsForNodeFs,
      ]),
    },
  },

  {
    files: ["src/**/*.ts", "dashboard/**/*.ts"],
    rules: {
      "unicorn/throw-new-error": "off", // Flags the `Schema.TaggedError<…>()(…)` class factory, and its autofix adds a `new` that breaks it. The rule exempts only `Data.TaggedError`.
    },
  },
]);
