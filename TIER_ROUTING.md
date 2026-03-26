# Three-Tier LLM Routing for NemoClaw

## What This Enhancement Does

This enhancement adds intelligent request routing across three simultaneously-loaded LLM inference servers. Instead of sending every request to a single endpoint, NemoClaw automatically selects the most appropriate model tier based on task complexity, context length, and explicit routing signals.

## Hardware Context

The target deployment is a **Tiiny AI Pocket Lab** — a pocket-sized ARM Linux device with 80 GB unified memory running three PowerInfer LLM inference servers simultaneously. NemoClaw runs natively on the same device as an always-on personal AI assistant, receiving messages via Telegram and routing them to the correct model tier automatically.

## Model Tier Table

| Tier | Port | Model | Type | Memory | Speed | Purpose |
|------|------|-------|------|--------|-------|---------|
| 1 (default) | 8001 | Qwen3-30B-A3B Q4 | Sparse MoE | ~18 GB | 35-50 t/s | General-purpose tasks |
| 2 (complex) | 8002 | Qwen3-32B Q4 | Dense | ~20 GB | 15-25 t/s | Deep reasoning, multi-step analysis |
| 3 (micro) | 8003 | Qwen3-4B Q4 | Micro dense | ~2.5 GB | 150-300 t/s | Simple tasks, notifications, templates |

All three models are resident in memory simultaneously.

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `TIER_ROUTING_ENABLED` | `false` | Set to `true` to enable three-tier routing |
| `TIER1_URL` | *(required when enabled)* | Tier 1 inference endpoint (e.g. `http://localhost:8001/v1`) |
| `TIER2_URL` | *(required when enabled)* | Tier 2 inference endpoint (e.g. `http://localhost:8002/v1`) |
| `TIER3_URL` | *(required when enabled)* | Tier 3 inference endpoint (e.g. `http://localhost:8003/v1`) |
| `TIER1_MODEL` | `qwen3-30b-a3b` | Model name for Tier 1 |
| `TIER2_MODEL` | `qwen3-32b` | Model name for Tier 2 |
| `TIER3_MODEL` | `qwen3-4b` | Model name for Tier 3 |
| `TIER2_TOKEN_THRESHOLD` | `8000` | Escalate to Tier 2 if estimated tokens exceed this |
| `TIER3_TOKEN_THRESHOLD` | `200` | Delegate to Tier 3 if estimated tokens are below this |
| `TIER_API_KEY` | `not-needed` | API key for local inference (usually not required) |
| `MAX_AGENTS` | `5` | Maximum concurrent agent executions |

## Routing Logic

**Default: Tier 1.** All requests go to Tier 1 unless a Tier 2 or Tier 3 signal is detected.

### Tier 2 Escalation (any of these triggers)

- Message contains tags: `[TIER2]`, `[COMPLEX]`, `[DEEP_REASON]`, `[ESCALATE]`
- Message contains keywords (case-insensitive): `"multi-step"`, `"analyze in depth"`, `"comprehensive plan"`, `"architectural decision"`, `"long-horizon"`
- Total token estimate exceeds `TIER2_TOKEN_THRESHOLD` (estimated as `JSON.stringify(messages).length / 4`)
- Model parameter equals `"tier2"`, `"dense"`, or `"qwen3-32b"`

### Tier 3 Delegation (any of these triggers, only if Tier 2 is NOT triggered)

- Message contains tags: `[TIER3]`, `[SIMPLE]`, `[MICRO]`, `[DELEGATE]`
- Message contains keywords (case-insensitive): `"send slack"`, `"send notification"`, `"format this"`, `"fill template"`, `"status update"`, `"summarize briefly"`
- Token estimate is below `TIER3_TOKEN_THRESHOLD`
- Model parameter equals `"tier3"`, `"micro"`, or `"qwen3-4b"`

**Tier 2 always beats Tier 3** when both signals are present.

### Examples

```
"Hello, what time is it?"                          → Tier 3 (short context)
"Please create a comprehensive plan for the Q4     → Tier 2 (keyword: "comprehensive plan")
 product launch across all regions."
"[TIER2] Analyze the codebase architecture"        → Tier 2 (tag)
"Send slack message to the team: build passed"     → Tier 3 (keyword: "send slack")
"Explain how the routing module works in detail"   → Tier 1 (default, no signals)
```

## Agent Pool Concurrency Cap

The `AgentPool` limits the number of concurrent agent executions to prevent memory pressure on resource-constrained devices. When the pool is full, new requests queue and wait for a slot to become available (with an optional timeout).

- Configured via `MAX_AGENTS` environment variable (default: 5, minimum: 1)
- Uses an async semaphore pattern for efficient non-blocking concurrency control
- Tracks statistics: active count, total acquired, released, and timed-out requests

## Starting Three PowerInfer Instances

```bash
# Terminal 1: Tier 1 — Sparse MoE (default)
powerinfer serve \
  --model qwen3-30b-a3b-q4_k_m.gguf \
  --host 0.0.0.0 --port 8001 \
  --ctx-size 32768 --n-gpu-layers 99

# Terminal 2: Tier 2 — Dense (complex reasoning)
powerinfer serve \
  --model qwen3-32b-q4_k_m.gguf \
  --host 0.0.0.0 --port 8002 \
  --ctx-size 32768 --n-gpu-layers 99

# Terminal 3: Tier 3 — Micro (simple tasks)
powerinfer serve \
  --model qwen3-4b-q4_k_m.gguf \
  --host 0.0.0.0 --port 8003 \
  --ctx-size 8192 --n-gpu-layers 99
```

Then configure NemoClaw:

```bash
export TIER_ROUTING_ENABLED=true
export TIER1_URL=http://localhost:8001/v1
export TIER2_URL=http://localhost:8002/v1
export TIER3_URL=http://localhost:8003/v1
export MAX_AGENTS=5
```

## Backward Compatibility

When `TIER_ROUTING_ENABLED` is not set or is `false`:

- NemoClaw behaves exactly as before this change
- No tier URL validation is performed
- No additional providers are registered
- The existing single-endpoint inference route is used unchanged

This is the default behavior. Zero configuration changes are required for existing deployments.

## Monitoring Routing Decisions

All routing decisions are logged at INFO level:

```
[TierRouter] Request routed to Tier 2 (qwen3-32b) — reason: keyword "comprehensive plan"
[TierRouter] Request routed to Tier 1 (qwen3-30b-a3b) — reason: default
[TierRouter] Request routed to Tier 3 (qwen3-4b) — reason: tag [SIMPLE]
```

Agent pool events are also logged:

```
[AgentPool] Slot acquired — active: 3/5
[AgentPool] Slot released — active: 2/5
[AgentPool] Pool full — queuing (active: 5/5)
```

On any routing error, the system fails safe to Tier 1 and logs the error:

```
[TierRouter] Error during routing: <error message>
```
