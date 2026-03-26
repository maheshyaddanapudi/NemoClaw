// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * TierConfig — Configuration for three-tier LLM routing.
 *
 * Loads from environment variables. When routing is disabled, NemoClaw
 * falls back to its original single-endpoint behavior with zero changes.
 */

export interface TierConfig {
  tier1Url: string;
  tier2Url: string;
  tier3Url: string;
  tier1Model: string;
  tier2Model: string;
  tier3Model: string;
  tier2TokenThreshold: number;
  tier3TokenThreshold: number;
  apiKey: string;
  routingEnabled: boolean;
  maxAgents: number;
}

/**
 * Load TierConfig from environment variables.
 *
 * When `TIER_ROUTING_ENABLED` is `"true"`, all three tier URLs are required.
 * When disabled (default), URL validation is skipped entirely.
 *
 * @throws {Error} if routing is enabled but required URLs are missing
 * @throws {Error} if MAX_AGENTS is less than 1
 */
export function tierConfigFromEnv(): TierConfig {
  const routingEnabled = process.env.TIER_ROUTING_ENABLED === "true";

  const tier1Url = process.env.TIER1_URL ?? "";
  const tier2Url = process.env.TIER2_URL ?? "";
  const tier3Url = process.env.TIER3_URL ?? "";

  if (routingEnabled) {
    if (!tier1Url) throw new Error("TIER1_URL is required when tier routing is enabled");
    if (!tier2Url) throw new Error("TIER2_URL is required when tier routing is enabled");
    if (!tier3Url) throw new Error("TIER3_URL is required when tier routing is enabled");
  }

  const tier2TokenThreshold = parseInt(process.env.TIER2_TOKEN_THRESHOLD ?? "8000", 10);
  const tier3TokenThreshold = parseInt(process.env.TIER3_TOKEN_THRESHOLD ?? "200", 10);
  const maxAgents = parseInt(process.env.MAX_AGENTS ?? "5", 10);

  if (maxAgents < 1) {
    throw new Error("MAX_AGENTS must be at least 1");
  }

  return {
    tier1Url,
    tier2Url,
    tier3Url,
    tier1Model: process.env.TIER1_MODEL ?? "qwen3-30b-a3b",
    tier2Model: process.env.TIER2_MODEL ?? "qwen3-32b",
    tier3Model: process.env.TIER3_MODEL ?? "qwen3-4b",
    tier2TokenThreshold,
    tier3TokenThreshold,
    apiKey: process.env.TIER_API_KEY ?? "not-needed",
    routingEnabled,
    maxAgents,
  };
}
