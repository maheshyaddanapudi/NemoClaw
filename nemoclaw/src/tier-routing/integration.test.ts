// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { TierConfig } from "./index.js";
import {
  tierConfigFromEnv,
  TierRouter,
  type TierRouterLogger,
  AgentPool,
  AgentPoolFullError,
} from "./index.js";

// ── Helpers ─────────────────────────────────────────────────────

const TIER_ENV_KEYS = [
  "TIER_ROUTING_ENABLED",
  "TIER1_URL",
  "TIER2_URL",
  "TIER3_URL",
  "TIER1_MODEL",
  "TIER2_MODEL",
  "TIER3_MODEL",
  "TIER2_TOKEN_THRESHOLD",
  "TIER3_TOKEN_THRESHOLD",
  "TIER_API_KEY",
  "MAX_AGENTS",
];

function setAllTierEnv(): void {
  process.env.TIER_ROUTING_ENABLED = "true";
  process.env.TIER1_URL = "http://localhost:8001/v1";
  process.env.TIER2_URL = "http://localhost:8002/v1";
  process.env.TIER3_URL = "http://localhost:8003/v1";
  process.env.TIER1_MODEL = "qwen3-30b-a3b";
  process.env.TIER2_MODEL = "qwen3-32b";
  process.env.TIER3_MODEL = "qwen3-4b";
  process.env.MAX_AGENTS = "3";
}

function clearAllTierEnv(): void {
  for (const key of TIER_ENV_KEYS) {
    delete process.env[key];
  }
}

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

// ── Integration Tests ───────────────────────────────────────────

describe("integration", () => {
  beforeEach(() => clearAllTierEnv());
  afterEach(() => clearAllTierEnv());

  it("routes plain message through Tier 1", () => {
    const router = new TierRouter(makeTierConfig(), silentLogger());
    const content = "What is the weather today? I need to know for planning my day ahead. ".repeat(20);
    const result = router.route([{ role: "user", content }]);
    expect(result.tier).toBe(1);
    expect(result.url).toBe("http://test-tier1/v1");
    expect(result.model).toBe("qwen3-30b-a3b");
  });

  it("routes [TIER2] message through Tier 2", () => {
    const router = new TierRouter(makeTierConfig(), silentLogger());
    const result = router.route([{ role: "user", content: "[TIER2] Analyze the entire architecture" }]);
    expect(result.tier).toBe(2);
    expect(result.url).toBe("http://test-tier2/v1");
    expect(result.model).toBe("qwen3-32b");
  });

  it("routes [SIMPLE] message through Tier 3", () => {
    const router = new TierRouter(makeTierConfig(), silentLogger());
    const result = router.route([{ role: "user", content: "[SIMPLE] Send a quick reply and confirm" }]);
    expect(result.tier).toBe(3);
    expect(result.url).toBe("http://test-tier3/v1");
    expect(result.model).toBe("qwen3-4b");
  });

  it("agent pool and tier router work together", async () => {
    const router = new TierRouter(makeTierConfig(), silentLogger());
    const pool = new AgentPool(3, { info: vi.fn() });

    const result = await pool.agentSlot(async () => {
      const content = "Normal request with enough text to not be tiny. ".repeat(25);
      return router.route([{ role: "user", content }]);
    });

    expect(result.tier).toBe(1);
    expect(pool.activeCount).toBe(0); // Released after slot
  });

  it("pool full blocks new agent", async () => {
    const pool = new AgentPool(1, { info: vi.fn() });
    await pool.acquire();

    await expect(
      pool.agentSlot(async () => "should not run", 0.01),
    ).rejects.toThrow(AgentPoolFullError);
  });

  it("routing logs tier decision", () => {
    const logger = silentLogger();
    const router = new TierRouter(makeTierConfig(), logger);
    router.route([{ role: "user", content: "[TIER2] Complex task" }]);
    expect(logger.info).toHaveBeenCalledWith(
      expect.stringContaining("[TierRouter] Request routed to Tier 2"),
    );
  });

  it("backward compat: single endpoint when routing disabled", () => {
    // When TIER_ROUTING_ENABLED is not set or false, the config loads with
    // routingEnabled=false. The caller (runner.ts) checks this flag and
    // skips the router entirely, preserving original behavior.
    const cfg = tierConfigFromEnv();
    expect(cfg.routingEnabled).toBe(false);
  });

  it("full config from env to router works end-to-end", () => {
    setAllTierEnv();
    const cfg = tierConfigFromEnv();
    const router = new TierRouter(cfg, silentLogger());
    const result = router.route([{ role: "user", content: "[ESCALATE] Big task" }]);
    expect(result.tier).toBe(2);
    expect(result.url).toBe("http://localhost:8002/v1");
  });

  it("missing tier URL raises on startup when routing enabled", () => {
    process.env.TIER_ROUTING_ENABLED = "true";
    process.env.TIER1_URL = "http://localhost:8001/v1";
    // Missing TIER2_URL and TIER3_URL
    expect(() => tierConfigFromEnv()).toThrow("TIER2_URL is required");
  });
});
