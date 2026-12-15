/**
 * Cost rules and the `irisCostMeter` session projection for dsh-iris-cost-meter.
 *
 * Costs are estimated from DSH's own token usage records and DeepSeek's
 * published CNY list prices. Amounts are kept as integer nano-yuan (1e-9 CNY)
 * so no floating point rounding accumulates in the projection state.
 */

const HOUR = 3_600_000;
const BEIJING_OFFSET = 8 * HOUR;

// 国务院办公厅 2026 / 2027 年部分节假日安排中的放假日期（区间两端都含）。
// 周末本来就是谷时；调休上班的周末仍按周末谷价，这一点与官方规则一致。
const HOLIDAY_RANGES = [
  '2026-01-01..2026-01-03',
  '2026-02-15..2026-02-23',
  '2026-04-04..2026-04-06',
  '2026-05-01..2026-05-05',
  '2026-06-19..2026-06-21',
  '2026-09-25..2026-09-27',
  '2026-10-01..2026-10-07',
  '2027-01-01..2027-01-03',
  '2027-02-05..2027-02-13',
  '2027-04-03..2027-04-05',
  '2027-05-01..2027-05-05',
  '2027-06-09..2027-06-09',
  '2027-09-15..2027-09-15',
  '2027-10-01..2027-10-07',
];

function expandHolidayRanges(ranges) {
  const out = new Set();
  for (const range of ranges) {
    const [a, b] = range.split('..');
    const start = Date.parse(a + 'T00:00:00Z');
    const end = Date.parse(b + 'T00:00:00Z');
    for (let t = start; t <= end; t += 86_400_000) {
      out.add(new Date(t).toISOString().slice(0, 10));
    }
  }
  return out;
}

export const HOLIDAYS = expandHolidayRanges(HOLIDAY_RANGES);

/** Beijing calendar date key (YYYY-MM-DD) for an epoch millisecond. */
export function dayKeyAt(ms) {
  return new Date(ms + BEIJING_OFFSET).toISOString().slice(0, 10);
}

/**
 * DeepSeek peak pricing: Beijing time, Monday-Friday, 09:00-12:00 and
 * 14:00-18:00, excluding Chinese statutory holidays. Everything else is off-peak.
 */
export function isPeakAt(ms) {
  const shifted = new Date(ms + BEIJING_OFFSET);
  const weekday = shifted.getUTCDay();
  if (weekday === 0 || weekday === 6) return false;
  if (HOLIDAYS.has(shifted.toISOString().slice(0, 10))) return false;
  const minutes = shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
  return (minutes >= 9 * 60 && minutes < 12 * 60) || (minutes >= 14 * 60 && minutes < 18 * 60);
}

// DeepSeek official CNY list price, as nano-yuan per token:
// [off-peak, peak]. Equivalent to the published 元/百万 tokens × 1000.
// Source: https://api-docs.deepseek.com/zh-cn/quick_start/pricing.md (checked 2026-12-15).
// cacheWrite has no separately published DeepSeek price; it is priced as cache-miss input.
// It is 0 for the DeepSeek routes observed here.
const PRICES = {
  'deepseek-flash': {
    cacheRead: [20, 40],       // 0.02 / 0.04 元 per 1M
    input: [1000, 2000],       // 1 / 2 元 per 1M
    cacheWrite: [1000, 2000],
    output: [4000, 8000],      // 4 / 8 元 per 1M
  },
  'deepseek-v4-pro': {
    cacheRead: [150, 300],     // 0.15 / 0.30 元 per 1M
    input: [4500, 9000],       // 4.5 / 9 元 per 1M
    cacheWrite: [4500, 9000],
    output: [13500, 27000],    // 13.5 / 27 元 per 1M
  },
};

// The pricing page says these retired names are still accepted and served by
// deepseek-flash at Flash prices.
const MODEL_ALIASES = {
  'deepseek-v4-flash': 'deepseek-flash',
  'deepseek-v4-flash-vision-exp': 'deepseek-flash',
};

const DEEPSEEK_PROVIDERS = new Set(['deepseek-official', 'deepseek-account']);

/**
 * Price bucket for one request, in nano-yuan per token, or null when unknown.
 * Ollama is a local runtime, so its API spend is zero.
 */
export function priceFor(provider, model, ms) {
  if (provider === 'ollama') return { cacheRead: 0, input: 0, cacheWrite: 0, output: 0 };
  if (!DEEPSEEK_PROVIDERS.has(provider)) return null;
  const key = MODEL_ALIASES[model] ?? model;
  const table = PRICES[key];
  if (table === undefined) return null;
  const tier = isPeakAt(ms) ? 1 : 0;
  return {
    cacheRead: table.cacheRead[tier],
    input: table.input[tier],
    cacheWrite: table.cacheWrite[tier],
    output: table.output[tier],
  };
}

function integerCount(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.trunc(value) : 0;
}

/** The four disjoint token buckets of one provider usage record. */
function bucketsOf(usage) {
  if (usage === null || typeof usage !== 'object') return null;
  const buckets = {
    input: integerCount(usage.inputTokens),
    output: integerCount(usage.outputTokens),
    cacheRead: integerCount(usage.cacheReadTokens),
    cacheWrite: integerCount(usage.cacheWriteTokens),
  };
  if (buckets.input + buckets.output + buckets.cacheRead + buckets.cacheWrite === 0) return null;
  return buckets;
}

function bucketsEqual(a, b) {
  return a.input === b.input && a.output === b.output
    && a.cacheRead === b.cacheRead && a.cacheWrite === b.cacheWrite;
}

function costInNano(buckets, price) {
  if (price === null) return 0;
  return buckets.input * price.input + buckets.output * price.output
    + buckets.cacheRead * price.cacheRead + buckets.cacheWrite * price.cacheWrite;
}

/** Mirror @deepseek-ai/dsh-llm's lastAssistantStreamChunk(stream, 'usage'). */
function usageFromStream(stream) {
  if (!Array.isArray(stream)) return undefined;
  for (let i = stream.length - 1; i >= 0; i -= 1) {
    const record = stream[i];
    if (record !== null && typeof record === 'object' && record.type === 'chunk'
      && record.chunk !== null && typeof record.chunk === 'object'
      && record.chunk.type === 'usage') return record.chunk.usage;
  }
  return undefined;
}

/** Same usage sample selection as dsh-token-meter's tokenUsage projection. */
function usageOf(event) {
  const data = event.data ?? {};
  if (event.type === 'assistant/message') return data.usage ?? usageFromStream(data.stream);
  if (event.type === 'assistant/attempt') return usageFromStream(data.stream);
  if (event.type === 'compaction/summary') return data.usage;
  return undefined;
}

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isNonNegativeInteger = value => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

function assertValidState(value) {
  if (!isObject(value)) throw new Error('irisCostMeter: state must be an object');
  if (!isNonNegativeInteger(value.inherited)) throw new Error('irisCostMeter: bad inherited');
  if (!isNonNegativeInteger(value.totalNano)) throw new Error('irisCostMeter: bad totalNano');
  if (typeof value.dayKey !== 'string') throw new Error('irisCostMeter: bad dayKey');
  if (!isNonNegativeInteger(value.dayNano)) throw new Error('irisCostMeter: bad dayNano');
  if (!isNonNegativeInteger(value.unpriced)) throw new Error('irisCostMeter: bad unpriced');
  if (value.route !== null) {
    if (!isObject(value.route) || typeof value.route.provider !== 'string' || typeof value.route.model !== 'string') {
      throw new Error('irisCostMeter: bad route');
    }
  }
  if (value.last !== null) {
    const last = value.last;
    if (!isObject(last) || !isNonNegativeInteger(last.turn) || !isNonNegativeInteger(last.step)
      || !isObject(last.buckets) || !isNonNegativeInteger(last.costNano)
      || typeof last.dayKey !== 'string' || typeof last.priced !== 'boolean'
      || !['input', 'output', 'cacheRead', 'cacheWrite'].every(k => isNonNegativeInteger(last.buckets[k]))) {
      throw new Error('irisCostMeter: bad last');
    }
  }
  return value;
}

function emptyState(inherited) {
  return {
    inherited,
    totalNano: 0,
    dayKey: '',
    dayNano: 0,
    unpriced: 0,
    route: null,
    last: null,
  };
}

function routeFromEvent(event) {
  const data = event.data ?? {};
  if (event.type === 'request/header') {
    const config = data.header?.config;
    if (config && typeof config.provider === 'string' && typeof config.model === 'string') {
      return { provider: config.provider, model: config.model };
    }
  } else if (event.type === 'request/context') {
    if (typeof data.provider === 'string' && typeof data.model === 'string') {
      return { provider: data.provider, model: data.model };
    }
  }
  return null;
}

const viewCache = new WeakMap();

export function viewOf(state) {
  const memo = viewCache.get(state);
  if (memo !== undefined) return memo;
  const view = {
    totalNano: state.totalNano,
    dayKey: state.dayKey,
    dayNano: state.dayNano,
    unpriced: state.unpriced > 0,
  };
  viewCache.set(state, view);
  return view;
}

const stateSchema = { parse: assertValidState };
const viewSchema = {
  parse(value) {
    if (!isObject(value) || !isNonNegativeInteger(value.totalNano)
      || typeof value.dayKey !== 'string' || !isNonNegativeInteger(value.dayNano)
      || typeof value.unpriced !== 'boolean') throw new Error('irisCostMeter: invalid view');
    return value;
  },
};

/**
 * One session's cost fold. It follows tokenUsage's "last sample for one
 * step replaces the previous sample; llm/retry-started opens a new slot; a
 * retry still adds to the total" rules, and also prices compaction summary
 * calls. Events inherited from a forked parent are ignored via `inherited`.
 */
export const costProjectionDefinition = {
  key: 'irisCostMeter',
  stateVersion: 1,
  stateSchema,
  init(_header, inheritedEventCount) {
    return emptyState(integerCount(inheritedEventCount));
  },
  apply(state, event) {
    // A fork's copied prefix belongs to its parent; only its own events are spent again here.
    if (event.seq < state.inherited) return state;

    if (event.type === 'llm/retry-started') {
      const last = state.last;
      if (last === null || last.turn !== event.data?.turn || last.step !== event.data?.step) return state;
      return { ...state, last: null };
    }

    if (event.type === 'request/header' || event.type === 'request/context') {
      const route = routeFromEvent(event);
      if (route === null) return state;
      if (state.route !== null && state.route.provider === route.provider && state.route.model === route.model) return state;
      return { ...state, route };
    }

    if (event.type !== 'assistant/message' && event.type !== 'assistant/attempt' && event.type !== 'compaction/summary') return state;

    const buckets = bucketsOf(usageOf(event));
    if (buckets === null) return state;

    const isStepEvent = event.type !== 'compaction/summary';
    const turn = isStepEvent ? event.data.turn : -1;
    const step = isStepEvent ? event.data.step : -1;
    const previous = isStepEvent && state.last !== null && state.last.turn === turn && state.last.step === step
      ? state.last : null;
    if (previous !== null && bucketsEqual(previous.buckets, buckets)) return state;

    let provider = null;
    let model = null;
    if (event.type === 'assistant/message') {
      provider = event.data.message?.source?.provider ?? state.route?.provider ?? null;
      model = event.data.message?.source?.model ?? state.route?.model ?? null;
    } else if (event.type === 'compaction/summary') {
      provider = event.data.provider ?? state.route?.provider ?? null;
      model = event.data.model ?? state.route?.model ?? null;
    } else if (state.route !== null) {
      provider = state.route.provider;
      model = state.route.model;
    }

    const price = provider !== null && model !== null ? priceFor(provider, model, event.time) : null;
    const priced = price !== null;
    const costNano = costInNano(buckets, price);
    const day = dayKeyAt(event.time);

    const previousCost = previous?.costNano ?? 0;
    const totalNano = state.totalNano - previousCost + costNano;

    let dayKey = state.dayKey;
    let dayNano = state.dayNano;
    if (dayKey !== day) {
      dayKey = day;
      dayNano = 0; // the daily bucket resets on the first cost event of a new Beijing calendar day
    } else if (previous !== null && previous.dayKey === day) {
      dayNano -= previousCost;
    }
    dayNano += costNano;

    const unpriced = state.unpriced - (previous !== null && !previous.priced ? 1 : 0) + (priced ? 0 : 1);
    const last = isStepEvent
      ? { turn, step, buckets, costNano, dayKey: day, priced }
      : state.last;

    return { ...state, totalNano, dayKey, dayNano, unpriced, last };
  },
  wire: {
    viewSchema,
    view: viewOf,
    summary: true,
  },
};
