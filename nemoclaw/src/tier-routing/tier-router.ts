// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * TierRouter — Routes inference requests to one of three model tiers.
 *
 * Tier 1 (default): Sparse MoE, fast general-purpose
 * Tier 2: Dense, complex reasoning
 * Tier 3: Micro, simple/short tasks
 *
 * Routing is deterministic and never throws — defaults to Tier 1 on any error.
 */

import type { TierConfig } from "./tier-config.js";

/** Message shape compatible with OpenAI chat completion messages. */
export interface ChatMessage {
  role?: string;
  content?: string;
  [key: string]: unknown;
}

/** Result returned by the router with the selected tier and its configuration. */
export interface RouteResult {
  tier: number;
  url: string;
  model: string;
  reason: string;
}

// ── Tier 2 signals ──────────────────────────────────────────────

const TIER2_TAGS = ["[TIER2]", "[COMPLEX]", "[DEEP_REASON]", "[ESCALATE]"];

const TIER2_KEYWORDS = [
  "multi-step",
  "analyze in depth",
  "comprehensive plan",
  "architectural decision",
  "long-horizon",
];

const TIER2_MODEL_ALIASES = ["tier2", "dense", "qwen3-32b"];

// ── Tier 3 signals ──────────────────────────────────────────────

const TIER3_TAGS = ["[TIER3]", "[SIMPLE]", "[MICRO]", "[DELEGATE]"];

const TIER3_KEYWORDS = [
  "send slack",
  "send notification",
  "format this",
  "fill template",
  "status update",
  "summarize briefly",
];

const TIER3_MODEL_ALIASES = ["tier3", "micro", "qwen3-4b"];

// ── Helpers ─────────────────────────────────────────────────────

function estimateTokens(messages: ChatMessage[]): number {
  return Math.floor(JSON.stringify(messages).length / 4);
}

function messagesContainTag(messages: ChatMessage[], tags: string[]): string | null {
  for (const msg of messages) {
    const content = String(msg.content ?? "");
    for (const tag of tags) {
      if (content.includes(tag)) return tag;
    }
  }
  return null;
}

function messagesContainKeyword(messages: ChatMessage[], keywords: string[]): string | null {
  for (const msg of messages) {
    const lower = String(msg.content ?? "").toLowerCase();
    for (const kw of keywords) {
      if (lower.includes(kw)) return kw;
    }
  }
  return null;
}

// ── Logger interface ────────────────────────────────────────────

export interface TierRouterLogger {
  info(message: string): void;
  error(message: string): void;
}

const defaultLogger: TierRouterLogger = {
  info: (msg: string) => process.stdout.write(msg + "\n"),
  error: (msg: string) => process.stderr.write(msg + "\n"),
};

// ── TierRouter ──────────────────────────────────────────────────

export class TierRouter {
  private readonly config: TierConfig;
  private readonly logger: TierRouterLogger;

  constructor(config: TierConfig, logger?: TierRouterLogger) {
    this.config = config;
    this.logger = logger ?? defaultLogger;
  }

  /**
   * Determine which tier a request should be routed to.
   *
   * Never throws — defaults to Tier 1 on any error.
   */
  determineTier(messages: ChatMessage[], model?: string): { tier: number; reason: string } {
    try {
      // ── Empty messages: safe default ────────────────────────
      if (!messages || messages.length === 0) {
        return { tier: 1, reason: "empty messages" };
      }

      // ── Check Tier 2 signals (highest priority) ─────────────
      if (model && TIER2_MODEL_ALIASES.includes(model.toLowerCase())) {
        return { tier: 2, reason: `model alias "${model}"` };
      }

      const tier2Tag = messagesContainTag(messages, TIER2_TAGS);
      if (tier2Tag) {
        return { tier: 2, reason: `tag ${tier2Tag}` };
      }

      const tier2Kw = messagesContainKeyword(messages, TIER2_KEYWORDS);
      if (tier2Kw) {
        return { tier: 2, reason: `keyword "${tier2Kw}"` };
      }

      const tokens = estimateTokens(messages);
      if (tokens > this.config.tier2TokenThreshold) {
        return { tier: 2, reason: `token estimate ${tokens} > ${this.config.tier2TokenThreshold}` };
      }

      // ── Check Tier 3 signals (only if Tier 2 not triggered) ─
      if (model && TIER3_MODEL_ALIASES.includes(model.toLowerCase())) {
        return { tier: 3, reason: `model alias "${model}"` };
      }

      const tier3Tag = messagesContainTag(messages, TIER3_TAGS);
      if (tier3Tag) {
        return { tier: 3, reason: `tag ${tier3Tag}` };
      }

      const tier3Kw = messagesContainKeyword(messages, TIER3_KEYWORDS);
      if (tier3Kw) {
        return { tier: 3, reason: `keyword "${tier3Kw}"` };
      }

      if (tokens < this.config.tier3TokenThreshold) {
        return { tier: 3, reason: `token estimate ${tokens} < ${this.config.tier3TokenThreshold}` };
      }

      // ── Default: Tier 1 ─────────────────────────────────────
      return { tier: 1, reason: "default" };
    } catch (err) {
      this.logger.error(
        `[TierRouter] Error during routing: ${err instanceof Error ? err.message : String(err)}`,
      );
      return { tier: 1, reason: "error fallback" };
    }
  }

  /**
   * Get the endpoint URL for a given tier.
   *
   * @throws {Error} for invalid tier numbers
   */
  getTierUrl(tier: number): string {
    switch (tier) {
      case 1:
        return this.config.tier1Url;
      case 2:
        return this.config.tier2Url;
      case 3:
        return this.config.tier3Url;
      default:
        throw new Error(`Invalid tier: ${tier}. Must be 1, 2, or 3.`);
    }
  }

  /**
   * Get the model name for a given tier.
   *
   * @throws {Error} for invalid tier numbers
   */
  getTierModelName(tier: number): string {
    switch (tier) {
      case 1:
        return this.config.tier1Model;
      case 2:
        return this.config.tier2Model;
      case 3:
        return this.config.tier3Model;
      default:
        throw new Error(`Invalid tier: ${tier}. Must be 1, 2, or 3.`);
    }
  }

  /**
   * Route a request: determine the tier and return full routing info.
   *
   * Logs the routing decision at INFO level.
   */
  route(messages: ChatMessage[], model?: string): RouteResult {
    const { tier, reason } = this.determineTier(messages, model);
    const url = this.getTierUrl(tier);
    const modelName = this.getTierModelName(tier);

    this.logger.info(
      `[TierRouter] Request routed to Tier ${tier} (${modelName}) — reason: ${reason}`,
    );

    return { tier, url, model: modelName, reason };
  }
}
