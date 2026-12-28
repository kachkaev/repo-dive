import { expect, test } from "@effect/vitest";

import {
  deriveContributorKind,
  normalizeContributorName,
  prettifyAuthorEmail,
  usernameFromEmail,
} from "./contributor-identity.ts";

test("usernameFromEmail takes the local part, and only a real one", () => {
  expect(usernameFromEmail("carol@example.com")).toBe("carol");
  expect(usernameFromEmail("alice")).toBeUndefined();
  expect(usernameFromEmail("@example.com")).toBeUndefined();
});

test("deriveContributorKind classifies bots and AI agents", () => {
  expect(deriveContributorKind("Alice <alice@example.com>")).toBe("human");
  expect(
    deriveContributorKind(
      "renovate[bot] <29139614+renovate[bot]@users.noreply.github.com>",
    ),
  ).toBe("bot");
  expect(deriveContributorKind("dependabot[bot] <dependabot[bot]>")).toBe(
    "bot",
  );
  expect(
    deriveContributorKind(
      "Copilot <198982749+Copilot@users.noreply.github.com>",
    ),
  ).toBe("ai");
  expect(deriveContributorKind("Claude <noreply@anthropic.com>")).toBe("ai");
  expect(deriveContributorKind("Claude Opus 4.5 <noreply@anthropic.com>")).toBe(
    "ai",
  );
  expect(
    deriveContributorKind(
      "Devin AI <158243242+devin-ai-integration@users.noreply.github.com>",
    ),
  ).toBe("ai");
  expect(deriveContributorKind("Cursor Agent <cursoragent@cursor.com>")).toBe(
    "ai",
  );
  expect(deriveContributorKind("aider <aider@aider.chat>")).toBe("ai");
  expect(deriveContributorKind("Codex <noreply@openai.com>")).toBe("ai");
  expect(deriveContributorKind("GPT-5 Codex <codex@openai.com>")).toBe("ai");
  expect(deriveContributorKind("Claude <claude@anthropic.com>")).toBe("ai");
});

test("deriveContributorKind keeps humans whose names contain an agent word", () => {
  // Agent tokens only count as whole words…
  expect(deriveContributorKind("Sam Devine <sam@example.com>")).toBe("human");
  expect(
    deriveContributorKind("devine <12345+devine@users.noreply.github.com>"),
  ).toBe("human");
  expect(deriveContributorKind("Kai Haider <haider@example.com>")).toBe(
    "human",
  );
  expect(deriveContributorKind("Open Air <hello@openair.example>")).toBe(
    "human",
  );
  // …and Claude / Devin are given names, human without agent evidence.
  expect(deriveContributorKind("Claude Martin <claude@example.com>")).toBe(
    "human",
  );
  expect(deriveContributorKind("Jean-Claude Dus <jcd@example.com>")).toBe(
    "human",
  );
  expect(deriveContributorKind("Devin Smith <devin@example.com>")).toBe(
    "human",
  );
  // The evidence word has to be a word of its own, not a name's first syllable.
  expect(deriveContributorKind("Claude Aimard <ca@example.com>")).toBe("human");
  expect(deriveContributorKind("Devin Aitken <da@example.com>")).toBe("human");
});

test("deriveContributorKind treats a vendor domain as an employer, not an agent", () => {
  expect(deriveContributorKind("Robin Ellis <robinellis@openai.com>")).toBe(
    "human",
  );
  expect(deriveContributorKind("Sam Human <sam@anthropic.com>")).toBe("human");
  expect(deriveContributorKind("Jane Doe <jane@cursor.com>")).toBe("human");
});

test("deriveContributorKind treats a trailing bot word in the name as a bot", () => {
  expect(deriveContributorKind("Release bot <release@example.com>")).toBe(
    "bot",
  );
  expect(deriveContributorKind("deploy-bot <deploy@example.com>")).toBe("bot");
  expect(deriveContributorKind("Changeset Bot <changeset@example.com>")).toBe(
    "bot",
  );
  // The word has to end the name, and be a word — not part of one, not in the email.
  expect(deriveContributorKind("Kate Talbot <kate@example.com>")).toBe("human");
  expect(deriveContributorKind("Alice <alice-bot@example.com>")).toBe("human");
  expect(deriveContributorKind("Bot Smith <bs@example.com>")).toBe("human");
});

test("normalizeContributorName drops the [bot] suffix and capitalizes", () => {
  expect(normalizeContributorName("renovate[bot]")).toBe("Renovate");
  expect(normalizeContributorName("dependabot[bot]")).toBe("Dependabot");
  expect(normalizeContributorName("github-actions[bot]")).toBe(
    "Github-actions",
  );
  expect(normalizeContributorName("Copilot[bot]")).toBe("Copilot");
});

test("normalizeContributorName leaves ordinary names untouched", () => {
  expect(normalizeContributorName("alice")).toBe("alice");
  expect(normalizeContributorName("Alice Smith")).toBe("Alice Smith");
  expect(normalizeContributorName("alice@example.com")).toBe(
    "alice@example.com",
  );
  // A degenerate "[bot]"-only name would strip to nothing — keep it verbatim.
  expect(normalizeContributorName("[bot]")).toBe("[bot]");
});

test("prettifyAuthorEmail shortens GitHub noreply addresses", () => {
  expect(prettifyAuthorEmail("12345+alice@users.noreply.github.com")).toBe(
    "alice",
  );
  expect(prettifyAuthorEmail("bob@users.noreply.github.com")).toBe("bob");
  expect(prettifyAuthorEmail("carol@example.com")).toBe("carol@example.com");
});
