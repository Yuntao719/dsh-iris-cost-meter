window.__ModuleLoader__.load({
  id: 'dsh-iris-cost-meter',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const NS = 'dshIrisCostMeter';

    const ZH = {
      'label.session': '本会话',
      'label.today': '今日',
      'label.todayAll': '今日消耗白饭',
      'hint.peak': 'DeepSeek 当前为高峰时段（标准价）',
      'hint.offpeak': 'DeepSeek 当前为空闲时段（半价）',
      'hint.cost': '按 DeepSeek 官方价目表估算，不是账单',
      'hint.todayAll': '按 DeepSeek 官方价目表估算的今日全部 DSH 会话花费，不是账单',
      'hint.unpriced': '含未定价的模型用量，金额只是已知部分',
    };
    const EN = {
      'label.session': 'Session',
      'label.today': 'Today',
      'label.todayAll': "Today's spend",
      'hint.peak': 'DeepSeek peak pricing in effect (full price)',
      'hint.offpeak': 'DeepSeek off-peak pricing in effect (half price)',
      'hint.cost': "Estimated from DeepSeek's official list prices; not a bill",
      'hint.todayAll': "Estimated DeepSeek cost across all DSH sessions today; not a bill",
      'hint.unpriced': 'Includes usage from an unpriced model; amount is only the known part',
    };
    const DICTS = { zh: ZH, en: EN, ja: EN, es: EN, fr: EN, de: EN, ru: EN, pt: EN };

    const HOUR = 3_600_000;
    const DAY = 24 * HOUR;
    const BEIJING_OFFSET = 8 * HOUR;

    // Same official 2026/2027 statutory-holiday dates as the Host half.
    const HOLIDAY_RANGES = [
      '2026-01-01..2026-01-03', '2026-02-15..2026-02-23', '2026-04-04..2026-04-06',
      '2026-05-01..2026-05-05', '2026-06-19..2026-06-21', '2026-09-25..2026-09-27',
      '2026-10-01..2026-10-07', '2027-01-01..2027-01-03', '2027-02-05..2027-02-13',
      '2027-04-03..2027-04-05', '2027-05-01..2027-05-05', '2027-06-09..2027-06-09',
      '2027-09-15..2027-09-15', '2027-10-01..2027-10-07',
    ];
    const HOLIDAYS = new Set();
    for (const range of HOLIDAY_RANGES) {
      const parts = range.split('..');
      const start = Date.parse(parts[0] + 'T00:00:00Z');
      const end = Date.parse(parts[1] + 'T00:00:00Z');
      for (let t = start; t <= end; t += DAY) HOLIDAYS.add(new Date(t).toISOString().slice(0, 10));
    }

    function dayKeyAt(ms) {
      return new Date(ms + BEIJING_OFFSET).toISOString().slice(0, 10);
    }

    function isPeakAt(ms) {
      const shifted = new Date(ms + BEIJING_OFFSET);
      const weekday = shifted.getUTCDay();
      if (weekday === 0 || weekday === 6) return false;
      if (HOLIDAYS.has(shifted.toISOString().slice(0, 10))) return false;
      const minutes = shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
      return (minutes >= 9 * 60 && minutes < 12 * 60) || (minutes >= 14 * 60 && minutes < 18 * 60);
    }

    // One wake-up for the next midnight (daily reset) or the next pricing
    // window edge on which the H/L state actually flips. No polling.
    function nextBoundary(now) {
      const shifted = new Date(now + BEIJING_OFFSET);
      const year = shifted.getUTCFullYear();
      const month = shifted.getUTCMonth();
      const date = shifted.getUTCDate();
      let next = Date.UTC(year, month, date + 1) - BEIJING_OFFSET;
      for (let d = 0; d < 16; d += 1) {
        const base = Date.UTC(year, month, date + d) - BEIJING_OFFSET;
        for (const hour of [9, 12, 14, 18]) {
          const t = base + hour * HOUR;
          if (t > now && t < next && isPeakAt(t - HOUR) !== isPeakAt(t)) next = t;
        }
      }
      return next;
    }

    function formatYuan(nano) {
      return (nano / 1e9).toFixed(3);
    }

    // Shared little clock: a single timeout to the next midnight or pricing
    // edge, re-armed after it fires. A visibility refresh covers laptop sleep.
    function useBoundaryClock() {
      const [now, setNow] = React.useState(() => Date.now());
      React.useEffect(() => {
        let timer;
        const arm = () => {
          timer = setTimeout(() => {
            setNow(Date.now());
            arm();
          }, Math.max(250, nextBoundary(Date.now()) - Date.now() + 50));
        };
        arm();
        const onVisible = () => { if (!document.hidden) setNow(Date.now()); };
        document.addEventListener('visibilitychange', onVisible);
        return () => {
          clearTimeout(timer);
          document.removeEventListener('visibilitychange', onVisible);
        };
      }, []);
      return now;
    }

    const rootStyle = {
      display: 'inline-flex',
      alignItems: 'center',
      minWidth: 0,
      padding: '1px 8px',
      color: 'var(--dsw-alias-label-tertiary)',
      fontSize: 'calc(var(--dsh-content-font-size-secondary, 13px) - 1px)',
      lineHeight: 'calc(20px + var(--dsh-content-font-delta-secondary, 0px))',
      fontVariantNumeric: 'tabular-nums',
      whiteSpace: 'nowrap',
    };
    const sepStyle = { color: 'var(--dsw-alias-separator-primary)', margin: '0 6px' };

    const cardStyle = {
      flex: '1 1 100%',
      boxSizing: 'border-box',
      position: 'relative',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: '8px',
      margin: '4px 12px 6px',
      padding: '6px 10px',
      border: 0,
      borderRadius: 'var(--dsw-radius-md)',
      background: 'color-mix(in srgb, var(--dsw-alias-bg-layer-1) 82%, transparent)',
      color: 'var(--dsw-alias-label-secondary)',
      fontSize: '11px',
      lineHeight: '16px',
      whiteSpace: 'nowrap',
      overflow: 'hidden',
      isolation: 'isolate',
      backdropFilter: 'blur(14px) saturate(1.35)',
      WebkitBackdropFilter: 'blur(14px) saturate(1.35)',
      boxShadow: [
        '0 1px 2px rgba(0,0,0,0.04)',
        '0 8px 22px -12px rgba(31,38,135,0.22)',
        'inset 0 0 12px -4px rgba(255,255,255,0.14)',
        'inset 1.5px 2.5px 1px -2px rgba(255,255,255,0.70)',
        'inset -1.5px -2px 1px -2px rgba(255,255,255,0.55)',
        'inset -0.3px -1px 4px 0 rgba(0,0,0,0.08)',
        'inset -1.5px 2.5px 0 -2px rgba(0,0,0,0.114)',
        'inset 0 3px 4px -2px rgba(0,0,0,0.114)',
        'inset 0 0.5px 3px 0 rgba(255,255,255,0.11)',
      ].join(', '),
    };
    const cardContentStyle = {
      position: 'relative',
      zIndex: 2,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: '8px',
      width: '100%',
    };
    // Neutral liquid glass: Glassy UI's bevel/specular-ring recipe (MIT,
    // alexburlis/glassyui) + LiquidGlassSkill's rim/backdrop-filter approach
    // (MIT, stormaref/LiquidGlassSkill). No coloured glass surface here; the
    // only phase colour is the tiny indicator dot.
    // Glassy UI's one-pixel specular ring: a masked gradient border, separate
    // from the bevel. Both stay white/neutral in both phases.
    const specularRingStyle = {
      position: 'absolute',
      inset: 0,
      zIndex: 1,
      boxSizing: 'border-box',
      padding: 1,
      borderRadius: 'inherit',
      pointerEvents: 'none',
      background: 'linear-gradient(to right bottom, rgba(255,255,255,0.88) 0%, rgba(255,255,255,0.22) 32%, rgba(255,255,255,0.22) 68%, rgba(255,255,255,0.58) 100%)',
      WebkitMask: 'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)',
      WebkitMaskComposite: 'xor',
      mask: 'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)',
      maskComposite: 'exclude',
    };
    const phaseDotStyle = {
      display: 'inline-block',
      width: '6px',
      height: '6px',
      borderRadius: '50%',
      flex: 'none',
      transition: 'background-color 900ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 900ms cubic-bezier(0.22, 1, 0.36, 1)',
    };

    function CostMeter(props) {
      const { useProjection, useSessions, sessionId, t } = props;
      const now = useBoundaryClock();
      const own = useProjection('irisCostMeter');
      const byId = useSessions(state => state.byId) || {};
      const listed = byId[sessionId]?.projectionValues?.irisCostMeter;
      const self = own ?? listed;

      const today = dayKeyAt(now);
      const sessionTodayNano = self !== undefined && self.dayKey === today ? self.dayNano : 0;
      const unpriced = self !== undefined && self.unpriced;
      const ownText = self === undefined ? '—' : '¥' + formatYuan(self.totalNano) + (unpriced ? '?' : '');
      const todayText = self === undefined ? '—' : '¥' + formatYuan(sessionTodayNano) + (unpriced ? '?' : '');

      return h('span', {
        'data-composer-stat': 'iris-cost-meter',
        style: rootStyle,
        title: unpriced ? t('hint.cost') + '；' + t('hint.unpriced') : t('hint.cost'),
      },
        h('span', null, t('label.session'), ' ', ownText),
        h('span', { style: sepStyle, 'aria-hidden': true }, '·'),
        h('span', null, t('label.today'), ' ', todayText),
      );
    }

    // The built-in token-total / cache-hit pill (`usage`, order 1) is replaced
    // by an empty component at the same id and order, so it disappears only
    // while this bundle is enabled. The existing `activity` pill is untouched.
    function UsageHidden() {
      return null;
    }

    // All-session total goes in a small card at the sidebar foot, directly
    // above the account launcher (avatar + name). Rendered through the list
    // action slot; the rail state (`wide: false`) hides the card.
    function TodayAllCard(props) {
      const { wide, useSessions, t } = props;
      const now = useBoundaryClock();
      const byId = useSessions(state => state.byId) || {};
      if (!wide) return null;

      const today = dayKeyAt(now);
      let todayNano = 0;
      let haveValue = false;
      let unpriced = false;
      for (const id of Object.keys(byId)) {
        const value = byId[id]?.projectionValues?.irisCostMeter;
        if (value === undefined) continue;
        haveValue = true;
        if (value.dayKey === today) {
          todayNano += value.dayNano;
          if (value.unpriced) unpriced = true;
        }
      }
      const valueText = haveValue ? '¥' + formatYuan(todayNano) + (unpriced ? '?' : '') : '—';
      const peak = isPeakAt(now);
      const phaseHint = peak ? t('hint.peak') : t('hint.offpeak');
      let hint = t('hint.todayAll') + '；' + phaseHint;
      if (unpriced) hint += '；' + t('hint.unpriced');
      const dotStyle = {
        ...phaseDotStyle,
        backgroundColor: peak ? '#f2b705' : '#3b8cff',
        boxShadow: peak
          ? '0 0 0 1px rgba(255,255,255,0.75), 0 0 5px rgba(242,183,5,0.50), inset 0 1px 1px rgba(255,255,255,0.45)'
          : '0 0 0 1px rgba(255,255,255,0.75), 0 0 5px rgba(59,140,255,0.50), inset 0 1px 1px rgba(255,255,255,0.45)',
      };

      return h('div', {
        'data-iris-cost-all-today': '',
        'data-iris-cost-phase': peak ? 'peak' : 'offpeak',
        style: cardStyle,
        title: hint,
      },
        h('span', { style: specularRingStyle, 'aria-hidden': true }),
        h('span', { style: cardContentStyle },
          h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', minWidth: 0 } },
            h('span', { style: dotStyle, 'aria-hidden': true, 'data-iris-cost-dot': peak ? 'peak' : 'offpeak' }),
            h('span', null, t('label.todayAll')),
          ),
          h('span', { style: { color: 'var(--dsw-alias-label-primary)', fontVariantNumeric: 'tabular-nums', fontWeight: 500 } }, valueText),
        ),
      );
    }

    return {
      inject: ['slots', 'locale', 'sessions'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, DICTS), 'dsh-iris-cost-meter: dictionaries');

        // "Today across all sessions" includes sessions not opened in this
        // browser. Their summary values may predate this new projection, so
        // ask the Host to compute it once for any listed session that lacks it.
        const sessions = ctx.sessions;
        const requested = new Set();
        const ensureProjectionValues = () => {
          if (!sessions) return;
          const snapshot = sessions.list.getSnapshot();
          for (const id of snapshot.ids) {
            if (snapshot.byId[id]?.projectionValues?.irisCostMeter !== undefined) continue;
            if (requested.has(id)) continue;
            requested.add(id);
            Promise.resolve(sessions.refreshProjections(id)).catch(() => { requested.delete(id); });
          }
        };
        ctx.effect(() => {
          if (!sessions) return undefined;
          const stop = sessions.list.subscribe(ensureProjectionValues);
          Promise.resolve(sessions.refresh()).catch(() => {});
          ensureProjectionValues();
          return stop;
        }, 'dsh-iris-cost-meter: warm session summaries');

        // Hide the built-in token total / cache hit pill while enabled.
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock',
          id: 'usage',
          order: 1,
          priority: -1,
        }, UsageHidden));

        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock',
          id: 'iris-cost-meter',
          order: 2,
          locale: NS,
        }, CostMeter));

        ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
          name: 'sidebar.footer.action',
          id: 'iris-cost-today-all',
          order: 100,
          locale: NS,
        }, TodayAllCard));
      },
    };
  },
});
