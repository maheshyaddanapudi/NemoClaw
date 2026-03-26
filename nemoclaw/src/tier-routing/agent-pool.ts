// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * AgentPool — Async concurrency limiter for agent execution slots.
 *
 * Uses a promise-based semaphore pattern to cap the number of concurrent
 * agent executions. This prevents the device from being overwhelmed when
 * multiple requests arrive simultaneously.
 */

// ── Error ───────────────────────────────────────────────────────

export class AgentPoolFullError extends Error {
  readonly maxAgents: number;
  readonly timeout: number;

  constructor(maxAgents: number, timeout: number) {
    super(`Agent pool full (${maxAgents} active agents). Timed out after ${timeout}s.`);
    this.name = "AgentPoolFullError";
    this.maxAgents = maxAgents;
    this.timeout = timeout;
  }
}

// ── Logger interface ────────────────────────────────────────────

export interface AgentPoolLogger {
  info(message: string): void;
}

const defaultLogger: AgentPoolLogger = {
  info: (msg: string) => process.stdout.write(msg + "\n"),
};

// ── Waiter ──────────────────────────────────────────────────────

interface Waiter {
  resolve: (acquired: boolean) => void;
}

// ── AgentPool ───────────────────────────────────────────────────

export class AgentPool {
  private readonly _maxAgents: number;
  private _active: number;
  private readonly _waiters: Waiter[];
  private readonly logger: AgentPoolLogger;

  // Stats
  private _totalAcquired: number;
  private _totalReleased: number;
  private _totalTimeouts: number;

  constructor(maxAgents: number = 5, logger?: AgentPoolLogger) {
    this._maxAgents = maxAgents;
    this._active = 0;
    this._waiters = [];
    this.logger = logger ?? defaultLogger;
    this._totalAcquired = 0;
    this._totalReleased = 0;
    this._totalTimeouts = 0;
  }

  /**
   * Acquire an agent slot. Returns true if acquired, false if timed out.
   *
   * @param timeout — Timeout in seconds. If undefined, waits indefinitely.
   */
  async acquire(timeout?: number): Promise<boolean> {
    if (this._active < this._maxAgents) {
      this._active++;
      this._totalAcquired++;
      this.logger.info(
        `[AgentPool] Slot acquired — active: ${this._active}/${this._maxAgents}`,
      );
      return true;
    }

    this.logger.info(
      `[AgentPool] Pool full — queuing (active: ${this._maxAgents}/${this._maxAgents})`,
    );

    return new Promise<boolean>((resolve) => {
      const waiter: Waiter = { resolve };
      this._waiters.push(waiter);

      if (timeout !== undefined) {
        const timer = setTimeout(() => {
          const idx = this._waiters.indexOf(waiter);
          if (idx !== -1) {
            this._waiters.splice(idx, 1);
            this._totalTimeouts++;
            resolve(false);
          }
        }, timeout * 1000);

        // Override resolve to also clear the timer
        const originalResolve = waiter.resolve;
        waiter.resolve = (acquired: boolean) => {
          clearTimeout(timer);
          originalResolve(acquired);
        };
      }
    });
  }

  /**
   * Release an agent slot, allowing a waiting request to proceed.
   */
  release(): void {
    if (this._active <= 0) return;

    if (this._waiters.length > 0) {
      const next = this._waiters.shift()!;
      // Keep _active the same (slot transfers to the waiter)
      this._totalReleased++;
      this._totalAcquired++;
      this.logger.info(
        `[AgentPool] Slot released — active: ${this._active}/${this._maxAgents}`,
      );
      next.resolve(true);
    } else {
      this._active--;
      this._totalReleased++;
      this.logger.info(
        `[AgentPool] Slot released — active: ${this._active}/${this._maxAgents}`,
      );
    }
  }

  /**
   * Async disposable context for an agent slot.
   *
   * Usage:
   *   const release = await pool.acquireSlot(10);
   *   try { ... } finally { release(); }
   *
   * Or use the agentSlot() wrapper for automatic cleanup.
   *
   * @throws {AgentPoolFullError} if timeout is exceeded
   */
  async agentSlot<T>(fn: () => Promise<T>, timeout?: number): Promise<T> {
    const acquired = await this.acquire(timeout);
    if (!acquired) {
      throw new AgentPoolFullError(this._maxAgents, timeout ?? 0);
    }
    try {
      return await fn();
    } finally {
      this.release();
    }
  }

  get activeCount(): number {
    return this._active;
  }

  get availableSlots(): number {
    return this._maxAgents - this._active;
  }

  get maxAgents(): number {
    return this._maxAgents;
  }

  getStats(): {
    activeCount: number;
    availableSlots: number;
    maxAgents: number;
    totalAcquired: number;
    totalReleased: number;
    totalTimeouts: number;
  } {
    return {
      activeCount: this._active,
      availableSlots: this._maxAgents - this._active,
      maxAgents: this._maxAgents,
      totalAcquired: this._totalAcquired,
      totalReleased: this._totalReleased,
      totalTimeouts: this._totalTimeouts,
    };
  }
}
