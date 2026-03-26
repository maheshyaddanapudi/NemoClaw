// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, vi } from "vitest";
import type { TierConfig } from "./tier-config.js";
import { TierRouter, type ChatMessage, type TierRouterLogger } from "./tier-router.js";

// ── Fixtures ────────────────────────────────────────────────────

function makeTierConfig(overrides?: Partial<TierConfig>): TierConfig {
  return {
    tier1Url: "http://test-tier1/v1",
    tier2Url: "http://test-tier2/v1",
    tier3Url: "http://test-tier3/v1",
    tier1Model: "qwen3-30b-a3b",
    tier2Model: "qwen3-32b",
    tier3Model: "qwen3-4b",
    tier2TokenThreshold: 8000,
    tier3TokenThreshold: 200,
    apiKey: "not-needed",
    routingEnabled: true,
    maxAgents: 5,
    ...overrides,
  };
}

function silentLogger(): TierRouterLogger {
  return { info: vi.fn(), error: vi.fn() };
}

function makeRouter(overrides?: Partial<TierConfig>): TierRouter {
  return new TierRouter(makeTierConfig(overrides), silentLogger());
}

function msg(content: string, role = "user"): ChatMessage {
  return { role, content };
}

// ── Tests ───────────────────────────────────────────────────────

describe("TierRouter", () => {
  // ── Default routing ─────────────────────────────────────────

  describe("default routing", () => {
    it("routes plain message to Tier 1", () => {
      // Message must be long enough to exceed tier3 threshold (200 token estimate)
      // JSON.stringify of the message array must be >= 800 chars (200 * 4)
      const router = makeRouter();
      const content = "This is a normal everyday message. ".repeat(30);
      const { tier } = router.determineTier([msg(content)]);
      expect(tier).toBe(1);
    });
  });

  // ── Tier 2 escalation ──────────────────────────────────────

  describe("Tier 2 escalation", () => {
    it("routes [TIER2] tag to Tier 2", () => {
      const router = makeRouter();
      const { tier } = router.determineTier([msg("[TIER2] Do something complex")]);
      expect(tier).toBe(2);
    });

    it("routes [COMPLEX] tag to Tier 2", () => {
      const router = makeRouter();
      const { tier } = router.determineTier([msg("[COMPLEX] Analyze this")]);
      expect(tier).toBe(2);
    });

    it("routes [DEEP_REASON] tag to Tier 2", () => {
      const router = makeRouter();
      const { tier } = router.determineTier([msg("[DEEP_REASON] Think deeply")]);
      expect(tier).toBe(2);
    });

    it("routes [ESCALATE] tag to Tier 2", () => {
      const router = makeRouter();
      const { tier } = router.determineTier([msg("[ESCALATE] Urgent analysis")]);
      expect(tier).toBe(2);
    });

    it('routes "multi-step" keyword to Tier 2', () => {
      const router = makeRouter();
      const { tier } = router.determineTier([msg("Please do a multi-step analysis")]);
      expect(tier).toBe(2);
    });

    it('routes "analyze in depth" keyword to Tier 2', () => {
      const router = makeRouter();
      const { tier } = router.determineTier([msg("Please analyze in depth")]);
      expect(tier).toBe(2);
    });

    it('routes "comprehensive plan" keyword to Tier 2', () => {
      const router = makeRouter();
      const { tier } = router.determineTier([msg("Create a comprehensive plan")]);
      expect(tier).toBe(2);
    });

    it('routes "architectural decision" keyword to Tier 2', () => {
      const router = makeRouter();
      const { tier } = router.determineTier([msg("Make an architectural decision")]);
      expect(tier).toBe(2);
    });

    it('routes "long-horizon" keyword to Tier 2', () => {
      const router = makeRouter();
      const { tier } = router.determineTier([msg("This is a long-horizon task")]);
      expect(tier).toBe(2);
    });

    it("routes long context to Tier 2", () => {
      const router = makeRouter({ tier2TokenThreshold: 100 });
      const longContent = "x".repeat(500); // 500 chars ÷ 4 = 125 tokens > 100
      const { tier } = router.determineTier([msg(longContent)]);
      expect(tier).toBe(2);
    });

    it('routes model="tier2" to Tier 2', () => {
      const router = makeRouter();
      const { tier } = router.determineTier([msg("Hello")], "tier2");
      expect(tier).toBe(2);
    });

    it('routes model="dense" to Tier 2', () => {
      const router = makeRouter();
      const { tier } = router.determineTier([msg("Hello")], "dense");
      expect(tier).toBe(2);
    });

    it('routes model="qwen3-32b" to Tier 2', () => {
      const router = makeRouter();
      const { tier } = router.determineTier([msg("Hello")], "qwen3-32b");
      expect(tier).toBe(2);
    });
  });

  // ── Tier 3 delegation ──────────────────────────────────────

  describe("Tier 3 delegation", () => {
    it("routes [TIER3] tag to Tier 3", () => {
      const router = makeRouter();
      const { tier } = router.determineTier([msg("[TIER3] Quick task")]);
      expect(tier).toBe(3);
    });

    it("routes [SIMPLE] tag to Tier 3", () => {
      const router = makeRouter();
      const { tier } = router.determineTier([msg("[SIMPLE] Easy one")]);
      expect(tier).toBe(3);
    });

    it("routes [MICRO] tag to Tier 3", () => {
      const router = makeRouter();
      const { tier } = router.determineTier([msg("[MICRO] Tiny task")]);
      expect(tier).toBe(3);
    });

    it("routes [DELEGATE] tag to Tier 3", () => {
      const router = makeRouter();
      const { tier } = router.determineTier([msg("[DELEGATE] Pass this along")]);
      expect(tier).toBe(3);
    });

    it('routes "send slack" keyword to Tier 3', () => {
      const router = makeRouter();
      const { tier } = router.determineTier([msg("Please send slack message")]);
      expect(tier).toBe(3);
    });

    it('routes "send notification" keyword to Tier 3', () => {
      const router = makeRouter();
      const { tier } = router.determineTier([msg("Send notification to team")]);
      expect(tier).toBe(3);
    });

    it('routes "format this" keyword to Tier 3', () => {
      const router = makeRouter();
      const { tier } = router.determineTier([msg("Format this text for me please")]);
      expect(tier).toBe(3);
    });

    it('routes "fill template" keyword to Tier 3', () => {
      const router = makeRouter();
      const { tier } = router.determineTier([msg("Fill template with these values")]);
      expect(tier).toBe(3);
    });

    it('routes "status update" keyword to Tier 3', () => {
      const router = makeRouter();
      const { tier } = router.determineTier([msg("Post a status update please")]);
      expect(tier).toBe(3);
    });

    it('routes "summarize briefly" keyword to Tier 3', () => {
      const router = makeRouter();
      const { tier } = router.determineTier([msg("Summarize briefly what happened")]);
      expect(tier).toBe(3);
    });

    it("routes short context to Tier 3", () => {
      const router = makeRouter({ tier3TokenThreshold: 200 });
      // Very short message: ~10 chars / 4 = ~2 tokens < 200
      const { tier } = router.determineTier([msg("Hi")]);
      expect(tier).toBe(3);
    });

    it('routes model="tier3" to Tier 3', () => {
      const router = makeRouter();
      const { tier } = router.determineTier([msg("Hello world, this is a normal message")], "tier3");
      expect(tier).toBe(3);
    });

    it('routes model="micro" to Tier 3', () => {
      const router = makeRouter();
      const { tier } = router.determineTier([msg("Hello world, this is a normal message")], "micro");
      expect(tier).toBe(3);
    });

    it('routes model="qwen3-4b" to Tier 3', () => {
      const router = makeRouter();
      const { tier } = router.determineTier([msg("Hello world, this is a normal message")], "qwen3-4b");
      expect(tier).toBe(3);
    });
  });

  // ── Edge cases ─────────────────────────────────────────────

  describe("edge cases", () => {
    it("Tier 2 beats Tier 3 when both signals present", () => {
      const router = makeRouter();
      const { tier } = router.determineTier([msg("[TIER2] [TIER3] Both present")]);
      expect(tier).toBe(2);
    });

    it("detects signals in system messages", () => {
      const router = makeRouter();
      const { tier } = router.determineTier([msg("[TIER2] System instruction", "system")]);
      expect(tier).toBe(2);
    });

    it("detects signals in user messages", () => {
      const router = makeRouter();
      const { tier } = router.determineTier([msg("[SIMPLE] User request", "user")]);
      expect(tier).toBe(3);
    });

    it("matches keywords case-insensitively", () => {
      const router = makeRouter();
      const { tier } = router.determineTier([msg("SEND SLACK message now")]);
      expect(tier).toBe(3);
    });

    it("routes empty messages to Tier 1", () => {
      const router = makeRouter();
      const { tier } = router.determineTier([]);
      expect(tier).toBe(1);
    });

    it("defaults to Tier 1 on exception during routing", () => {
      const router = makeRouter();
      // Force an error by passing something that will cause issues
      // The determineTier method catches all exceptions
      const malformed = null as unknown as ChatMessage[];
      const { tier } = router.determineTier(malformed);
      expect(tier).toBe(1);
    });

    it("handles non-Error exceptions during routing", () => {
      const logger = silentLogger();
      const router = new TierRouter(makeTierConfig(), logger);
      // Create a message that throws a non-Error value
      const badMessages = [
        {
          role: "user",
          get content(): string {
            throw "string error"; // eslint-disable-line no-throw-literal
          },
        },
      ] as ChatMessage[];
      const { tier } = router.determineTier(badMessages);
      expect(tier).toBe(1);
      expect(logger.error).toHaveBeenCalledWith(
        expect.stringContaining("string error"),
      );
    });
  });

  // ── Client methods ─────────────────────────────────────────

  describe("tier URL and model access", () => {
    it("returns correct URL for Tier 1", () => {
      const router = makeRouter();
      expect(router.getTierUrl(1)).toBe("http://test-tier1/v1");
    });

    it("returns correct URL for Tier 2", () => {
      const router = makeRouter();
      expect(router.getTierUrl(2)).toBe("http://test-tier2/v1");
    });

    it("returns correct URL for Tier 3", () => {
      const router = makeRouter();
      expect(router.getTierUrl(3)).toBe("http://test-tier3/v1");
    });

    it("throws for invalid tier number", () => {
      const router = makeRouter();
      expect(() => router.getTierUrl(4)).toThrow("Invalid tier: 4");
    });

    it("returns correct model name for each tier", () => {
      const router = makeRouter();
      expect(router.getTierModelName(1)).toBe("qwen3-30b-a3b");
      expect(router.getTierModelName(2)).toBe("qwen3-32b");
      expect(router.getTierModelName(3)).toBe("qwen3-4b");
    });

    it("throws for invalid tier in getTierModelName", () => {
      const router = makeRouter();
      expect(() => router.getTierModelName(0)).toThrow("Invalid tier: 0");
    });

    it("route() returns tier, url, model, and reason", () => {
      const router = makeRouter();
      const result = router.route([msg("Hello, how are you today?")]);
      expect(result).toHaveProperty("tier");
      expect(result).toHaveProperty("url");
      expect(result).toHaveProperty("model");
      expect(result).toHaveProperty("reason");
      expect(typeof result.tier).toBe("number");
      expect(typeof result.url).toBe("string");
    });

    it("route() returns correct URL for routed tier", () => {
      const router = makeRouter();
      const result = router.route([msg("[TIER2] Complex query")]);
      expect(result.tier).toBe(2);
      expect(result.url).toBe("http://test-tier2/v1");
      expect(result.model).toBe("qwen3-32b");
    });
  });

  // ── Default logger and misc coverage ────────────────────────

  describe("misc coverage", () => {
    it("uses default logger when none provided", () => {
      const writeSpy = vi.spyOn(process.stdout, "write").mockReturnValue(true);
      const router = new TierRouter(makeTierConfig());
      const content = "Hello world test message for routing. ".repeat(25);
      router.route([msg(content)]);
      expect(writeSpy).toHaveBeenCalled();
      writeSpy.mockRestore();
    });

    it("logs error when exception occurs during routing", () => {
      const logger = silentLogger();
      const router = new TierRouter(makeTierConfig(), logger);
      // Create a message whose content getter throws to trigger the catch block
      const badMessages = [
        {
          role: "user",
          get content(): string {
            throw new Error("boom");
          },
        },
      ] as ChatMessage[];
      const { tier } = router.determineTier(badMessages);
      expect(tier).toBe(1);
      expect(logger.error).toHaveBeenCalledWith(
        expect.stringContaining("[TierRouter] Error during routing"),
      );
    });

    it("getTierModelName throws for tier 0", () => {
      const router = makeRouter();
      expect(() => router.getTierModelName(0)).toThrow("Invalid tier: 0");
    });

    it("getTierUrl throws for negative tier", () => {
      const router = makeRouter();
      expect(() => router.getTierUrl(-1)).toThrow("Invalid tier: -1");
    });
  });

  // ── Routing disabled ───────────────────────────────────────

  describe("routing disabled fallback", () => {
    it("still returns Tier 1 as default when routing is enabled", () => {
      const router = makeRouter({ routingEnabled: true });
      const content = "Normal message that is medium length for testing. ".repeat(25);
      const { tier } = router.determineTier([msg(content)]);
      expect(tier).toBe(1);
    });

    it("determineTier still works when routing disabled (caller decides to skip)", () => {
      // When routing is disabled, the caller (runner.ts) simply doesn't call the router.
      // But if called anyway, the router still works — it has no internal routing_enabled check.
      const router = makeRouter({ routingEnabled: false });
      const { tier } = router.determineTier([msg("[TIER2] Complex")]);
      expect(tier).toBe(2);
    });
  });
});
