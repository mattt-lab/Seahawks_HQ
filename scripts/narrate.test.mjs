// Runs narrate.mjs against the real SDK with only the network stubbed, so the request shape and
// both response paths are checked without an API key.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readCurrent, writeCurrent } from "./lib/io.mjs";

vi.mock("./lib/io.mjs", () => ({ readCurrent: vi.fn(), writeCurrent: vi.fn() }));

const finalGame = () => ({
  meta: { seasonType: "REG" },
  record: { overall: { wins: 1, losses: 0, ties: 0, streak: 1 } },
  nextGame: {
    opponent: { name: "New England Patriots", abbr: "NE" },
    homeAway: "home",
    live: { status: "final", homeScore: 13, awayScore: 10 },
    gameStory: { turnoversByTeam: { NE: 3 }, scoringPlays: [] },
    recap: { text: null, blurbSource: null },
  },
  predictor: { edges: [] },
});

async function narrate(response) {
  const fetchMock = vi.fn(async () => new Response(
    JSON.stringify({ id: "msg_1", type: "message", role: "assistant", model: "claude-opus-5-5", ...response }),
    { status: 200, headers: { "content-type": "application/json" } },
  ));
  vi.stubGlobal("fetch", fetchMock);
  readCurrent.mockResolvedValue(finalGame());
  await import("./narrate.mjs");
  await vi.waitFor(() => expect(writeCurrent).toHaveBeenCalled());
  const [url, init] = fetchMock.mock.calls[0];
  return {
    recap: writeCurrent.mock.calls[0][0].nextGame.recap,
    url: String(url),
    headers: new Headers(init.headers),
    body: JSON.parse(init.body),
  };
}

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("narrate.mjs Claude call", () => {
  it("returns the text block that follows a thinking block, with fallbacks enabled", async () => {
    const { recap, url, headers, body } = await narrate({
      stop_reason: "end_turn",
      content: [
        { type: "thinking", thinking: "", signature: "sig" },
        { type: "text", text: " Seattle held on. " },
      ],
    });
    expect(recap).toEqual({ text: "Seattle held on.", blurbSource: "llm" });
    expect(url).toContain("/v1/messages");
    expect(headers.get("anthropic-beta")).toBe("server-side-fallback-2026-07-01");
    expect(body).toMatchObject({
      model: "claude-opus-5-5",
      max_tokens: 2048,
      output_config: { effort: "low" },
      fallbacks: "default",
    });
    expect(body).not.toHaveProperty("thinking");
  });

  it("keeps the deterministic text on a refusal, even if partial text came back", async () => {
    const { recap } = await narrate({
      stop_reason: "refusal",
      stop_details: { type: "refusal", category: "cyber" },
      content: [{ type: "text", text: "Partial" }],
    });
    expect(recap.blurbSource).toBe("fallback");
    expect(recap.text).toBe("Final: SEA 13, NE 10. Seattle forced 3 turnovers from the New England Patriots.");
  });
});
