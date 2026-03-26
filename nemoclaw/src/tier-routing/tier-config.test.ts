// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { tierConfigFromEnv } from "./tier-config.js";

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
  process.env.TIER2_TOKEN_THRESHOLD = "8000";
  process.env.TIER3_TOKEN_THRESHOLD = "200";
  process.env.TIER_API_KEY = "test-key";
  process.env.MAX_AGENTS = "5";
}

function clearAllTierEnv(): void {
  for (const key of TIER_ENV_KEYS) {
    delete process.env[key];
  }
}

// ── Tests ───────────────────────────────────────────────────────

describe("TierConfig", () => {
  beforeEach(() => clearAllTierEnv());
  afterEach(() => clearAllTierEnv());

  it("loads all values from env", () => {
    setAllTierEnv();
    const cfg = tierConfigFromEnv();

    expect(cfg.routingEnabled).toBe(true);
    expect(cfg.tier1Url).toBe("http://localhost:8001/v1");
    expect(cfg.tier2Url).toBe("http://localhost:8002/v1");
    expect(cfg.tier3Url).toBe("http://localhost:8003/v1");
    expect(cfg.tier1Model).toBe("qwen3-30b-a3b");
    expect(cfg.tier2Model).toBe("qwen3-32b");
    expect(cfg.tier3Model).toBe("qwen3-4b");
    expect(cfg.tier2TokenThreshold).toBe(8000);
    expect(cfg.tier3TokenThreshold).toBe(200);
    expect(cfg.apiKey).toBe("test-key");
    expect(cfg.maxAgents).toBe(5);
  });

  it("applies default values when optional env vars are not set", () => {
    // Routing disabled — no URLs required
    const cfg = tierConfigFromEnv();

    expect(cfg.routingEnabled).toBe(false);
    expect(cfg.tier1Model).toBe("qwen3-30b-a3b");
    expect(cfg.tier2Model).toBe("qwen3-32b");
    expect(cfg.tier3Model).toBe("qwen3-4b");
    expect(cfg.tier2TokenThreshold).toBe(8000);
    expect(cfg.tier3TokenThreshold).toBe(200);
    expect(cfg.apiKey).toBe("not-needed");
    expect(cfg.maxAgents).toBe(5);
  });

  it("requires TIER1_URL when routing is enabled", () => {
    process.env.TIER_ROUTING_ENABLED = "true";
    process.env.TIER2_URL = "http://localhost:8002/v1";
    process.env.TIER3_URL = "http://localhost:8003/v1";

    expect(() => tierConfigFromEnv()).toThrow("TIER1_URL is required");
  });

  it("requires TIER2_URL when routing is enabled", () => {
    process.env.TIER_ROUTING_ENABLED = "true";
    process.env.TIER1_URL = "http://localhost:8001/v1";
    process.env.TIER3_URL = "http://localhost:8003/v1";

    expect(() => tierConfigFromEnv()).toThrow("TIER2_URL is required");
  });

  it("requires TIER3_URL when routing is enabled", () => {
    process.env.TIER_ROUTING_ENABLED = "true";
    process.env.TIER1_URL = "http://localhost:8001/v1";
    process.env.TIER2_URL = "http://localhost:8002/v1";

    expect(() => tierConfigFromEnv()).toThrow("TIER3_URL is required");
  });

  it("skips URL validation when routing is disabled", () => {
    process.env.TIER_ROUTING_ENABLED = "false";
    // No URLs set — should NOT throw
    expect(() => tierConfigFromEnv()).not.toThrow();
  });

  it("parses token thresholds as integers", () => {
    process.env.TIER2_TOKEN_THRESHOLD = "12000";
    process.env.TIER3_TOKEN_THRESHOLD = "500";

    const cfg = tierConfigFromEnv();
    expect(cfg.tier2TokenThreshold).toBe(12000);
    expect(typeof cfg.tier2TokenThreshold).toBe("number");
    expect(cfg.tier3TokenThreshold).toBe(500);
    expect(typeof cfg.tier3TokenThreshold).toBe("number");
  });

  it("parses MAX_AGENTS as integer", () => {
    process.env.MAX_AGENTS = "10";

    const cfg = tierConfigFromEnv();
    expect(cfg.maxAgents).toBe(10);
    expect(typeof cfg.maxAgents).toBe("number");
  });

  it("rejects MAX_AGENTS less than 1", () => {
    process.env.MAX_AGENTS = "0";
    expect(() => tierConfigFromEnv()).toThrow("MAX_AGENTS must be at least 1");
  });
});
