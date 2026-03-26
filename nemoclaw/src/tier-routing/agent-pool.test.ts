// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, vi } from "vitest";
import { AgentPool, AgentPoolFullError, type AgentPoolLogger } from "./agent-pool.js";

// ── Fixtures ────────────────────────────────────────────────────

function silentLogger(): AgentPoolLogger {
  return { info: vi.fn() };
}

function makePool(max = 3): AgentPool {
  return new AgentPool(max, silentLogger());
}

// ── Tests ───────────────────────────────────────────────────────

describe("AgentPool", () => {
  // ── Basic behavior ─────────────────────────────────────────

  describe("basic behavior", () => {
    it("starts with zero active count", () => {
      const pool = makePool();
      expect(pool.activeCount).toBe(0);
    });

    it("starts with available slots equal to max", () => {
      const pool = makePool(5);
      expect(pool.availableSlots).toBe(5);
    });

    it("acquire decrements available slots", async () => {
      const pool = makePool();
      await pool.acquire();
      expect(pool.availableSlots).toBe(2);
      expect(pool.activeCount).toBe(1);
    });

    it("release increments available slots", async () => {
      const pool = makePool();
      await pool.acquire();
      pool.release();
      expect(pool.availableSlots).toBe(3);
      expect(pool.activeCount).toBe(0);
    });

    it("full acquire/release cycle restores initial state", async () => {
      const pool = makePool(2);
      await pool.acquire();
      await pool.acquire();
      expect(pool.availableSlots).toBe(0);
      pool.release();
      pool.release();
      expect(pool.availableSlots).toBe(2);
      expect(pool.activeCount).toBe(0);
    });

    it("reports correct initial stats", () => {
      const pool = makePool();
      const stats = pool.getStats();
      expect(stats).toEqual({
        activeCount: 0,
        availableSlots: 3,
        maxAgents: 3,
        totalAcquired: 0,
        totalReleased: 0,
        totalTimeouts: 0,
      });
    });

    it("reports correct stats after acquire", async () => {
      const pool = makePool();
      await pool.acquire();
      const stats = pool.getStats();
      expect(stats.activeCount).toBe(1);
      expect(stats.totalAcquired).toBe(1);
    });
  });

  // ── Concurrency ────────────────────────────────────────────

  describe("concurrency", () => {
    it("respects max agents", async () => {
      const pool = makePool(2);
      await pool.acquire();
      await pool.acquire();
      expect(pool.availableSlots).toBe(0);
      expect(pool.activeCount).toBe(2);
    });

    it("blocks when full until release", async () => {
      const pool = makePool(1);
      await pool.acquire();

      let acquired = false;
      const pending = pool.acquire().then((result) => {
        acquired = result;
        return result;
      });

      // Still blocked
      await new Promise((r) => setTimeout(r, 10));
      expect(acquired).toBe(false);

      // Release to unblock
      pool.release();
      const result = await pending;
      expect(result).toBe(true);
      expect(acquired).toBe(true);
    });

    it("times out when pool is full", async () => {
      const pool = makePool(1);
      await pool.acquire();

      const result = await pool.acquire(0.01); // 10ms timeout
      expect(result).toBe(false);
    });

    it("allows max_agents concurrent acquires", async () => {
      const pool = makePool(3);
      const results = await Promise.all([pool.acquire(), pool.acquire(), pool.acquire()]);
      expect(results).toEqual([true, true, true]);
      expect(pool.activeCount).toBe(3);
    });

    it("timeout of zero returns false immediately when full", async () => {
      const pool = makePool(1);
      await pool.acquire();
      const result = await pool.acquire(0);
      expect(result).toBe(false);
    });
  });

  // ── Context manager (agentSlot) ────────────────────────────

  describe("agentSlot context manager", () => {
    it("acquires on entry", async () => {
      const pool = makePool();
      await pool.agentSlot(async () => {
        expect(pool.activeCount).toBe(1);
      });
    });

    it("releases on normal exit", async () => {
      const pool = makePool();
      await pool.agentSlot(async () => {
        // inside slot
      });
      expect(pool.activeCount).toBe(0);
    });

    it("releases on exception", async () => {
      const pool = makePool();
      try {
        await pool.agentSlot(async () => {
          throw new Error("task failed");
        });
      } catch {
        // expected
      }
      expect(pool.activeCount).toBe(0);
    });

    it("throws AgentPoolFullError when full with timeout", async () => {
      const pool = makePool(1);
      await pool.acquire();

      await expect(pool.agentSlot(async () => {}, 0.01)).rejects.toThrow(AgentPoolFullError);
    });
  });

  // ── Stats tracking ─────────────────────────────────────────

  describe("stats tracking", () => {
    it("increments totalAcquired with each acquire", async () => {
      const pool = makePool();
      await pool.acquire();
      await pool.acquire();
      expect(pool.getStats().totalAcquired).toBe(2);
    });

    it("increments totalReleased with each release", async () => {
      const pool = makePool();
      await pool.acquire();
      await pool.acquire();
      pool.release();
      pool.release();
      expect(pool.getStats().totalReleased).toBe(2);
    });

    it("increments totalTimeouts with each timeout", async () => {
      const pool = makePool(1);
      await pool.acquire();
      await pool.acquire(0.01);
      await pool.acquire(0.01);
      expect(pool.getStats().totalTimeouts).toBe(2);
    });
  });

  // ── Misc coverage ──────────────────────────────────────────

  describe("misc coverage", () => {
    it("maxAgents getter returns configured max", () => {
      const pool = makePool(7);
      expect(pool.maxAgents).toBe(7);
    });

    it("release with timeout clears timer when slot becomes available", async () => {
      const pool = makePool(1);
      await pool.acquire();

      // Start a timed acquire that will be resolved by release before timeout
      const pending = pool.acquire(10); // 10s timeout — long enough
      // Give the waiter time to register
      await new Promise((r) => setTimeout(r, 5));
      pool.release(); // Should clear timer and resolve
      const result = await pending;
      expect(result).toBe(true);
    });

    it("uses default logger when none provided", async () => {
      // Exercises the default logger branch (line 33)
      const writeSpy = vi.spyOn(process.stdout, "write").mockReturnValue(true);
      const pool = new AgentPool(2);
      await pool.acquire();
      pool.release();
      expect(writeSpy).toHaveBeenCalled();
      writeSpy.mockRestore();
    });
  });

  // ── AgentPoolFullError ─────────────────────────────────────

  describe("AgentPoolFullError", () => {
    it("contains maxAgents in message", () => {
      const err = new AgentPoolFullError(5, 10);
      expect(err.message).toContain("5");
      expect(err.maxAgents).toBe(5);
    });

    it("contains timeout in message", () => {
      const err = new AgentPoolFullError(5, 10);
      expect(err.message).toContain("10");
      expect(err.timeout).toBe(10);
    });

    it("is an Error subclass", () => {
      const err = new AgentPoolFullError(5, 10);
      expect(err).toBeInstanceOf(Error);
    });
  });
});
