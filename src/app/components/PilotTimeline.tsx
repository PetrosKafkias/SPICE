import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  CalendarClock, CalendarDays, CalendarRange, Check, ChevronDown, ChevronRight, ClipboardList, Diamond, EyeOff, Flag,
  ChartGantt, List, MessagesSquare, Pencil, Plus, Repeat, Route, Shuffle, UsersRound, Video, X,
} from 'lucide-react';
import { toast } from 'sonner';
import ConfirmActionDialog from './ConfirmActionDialog';
import ModalPortal from './ModalPortal';
import TimelineItemDialog from './TimelineItemDialog';
import { useI18n } from '../context/I18nContext';
import { localeDefinition } from '../i18n/config';
import type { TranslationKey } from '../i18n/translations';
import { apiRequest } from '../lib/api';
import { localizedApiError } from '../lib/localizedApiError';
import {
  DATE_STATUS_KEYS, FORMAT_KEYS, daysBetween, isoDay, localDate, objectiveColour, progressOf, todayIso,
  type TimelineFormat, type TimelineItem, type TimelineKind, type TimelineProgress, type TimelineResponse,
} from '../lib/timeline';

interface Props {
  initiativeId: number;
  /** The Municipality or a facilitator previewing what citizens see. */
  citizenPreview?: boolean;
}

const LABEL_WIDTH = 292;

const FORMAT_ICONS: Record<TimelineFormat, typeof Video> = {
  preparation: ClipboardList,
  in_person: UsersRound,
  online: Video,
  hybrid: Shuffle,
  follow_up: MessagesSquare,
  other: CalendarDays,
};

const PROGRESS_KEYS: Record<TimelineProgress, TranslationKey> = {
  done: 'timeline.progress.done',
  now: 'timeline.progress.now',
  upcoming: 'timeline.progress.upcoming',
};

type DialogState = { item: TimelineItem | null; defaults: { kind: TimelineKind; phaseNumber: number | null } };

/** The fill of a bar: hatched while the dates are to be confirmed, faded once the activity is over. */
function barStyle(item: TimelineItem, progress: TimelineProgress): CSSProperties {
  const colour = objectiveColour(item.phaseNumber);
  const base = progress === 'done' ? `${colour.bar}8c` : colour.bar;
  if (item.dateStatus === 'tbd') {
    return { backgroundImage: `repeating-linear-gradient(135deg, ${base} 0 5px, ${colour.tint} 5px 9px)`, boxShadow: `inset 0 0 0 1.5px ${colour.bar}` };
  }
  return { backgroundColor: base };
}

/**
 * The pilot timeline in the Co-Creation Hub: what happens in the pilot, when, and what comes next. Citizens
 * follow it; the Municipality and its facilitators add, change and remove its activities and milestones.
 */
export default function PilotTimeline({ initiativeId, citizenPreview = false }: Props) {
  const { t, tp, formatDate, language } = useI18n();
  const [data, setData] = useState<TimelineResponse | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [view, setView] = useState<'chart' | 'list'>(() => (typeof window !== 'undefined' && window.matchMedia?.('(max-width: 767px)').matches ? 'list' : 'chart'));
  const [expanded, setExpanded] = useState<Set<string> | null>(null);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [viewing, setViewing] = useState<TimelineItem | null>(null);
  const [deleting, setDeleting] = useState<TimelineItem | null>(null);
  const [busy, setBusy] = useState(false);
  const today = todayIso();

  const load = useCallback(async () => {
    try {
      const response = await apiRequest<TimelineResponse>(`/api/hub/initiatives/${initiativeId}/timeline${citizenPreview ? '?view=citizen' : ''}`);
      setData(response);
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, [initiativeId, citizenPreview]);

  useEffect(() => { setData(null); setExpanded(null); void load(); }, [load]);

  const canManage = Boolean(data?.access.canManage);
  const items = useMemo(() => data?.items ?? [], [data]);
  const pilotItems = items.filter((item) => item.scope === 'pilot');
  const activities = items.filter((item) => item.kind === 'activity');
  const milestones = items.filter((item) => item.kind === 'milestone');

  // Dates in the reader's language: "3 Nov" in the chart, with the year where it helps.
  const dateLocale = localeDefinition(language).dateLocale;
  const day = useCallback((value: string, withYear = false) => formatDate(localDate(value), withYear ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' }), [formatDate]);
  const range = useCallback((item: TimelineItem) => {
    if (item.startDate === item.endDate) return day(item.startDate, true);
    const sameYear = item.startDate.slice(0, 4) === item.endDate.slice(0, 4);
    return `${day(item.startDate, !sameYear)} – ${day(item.endDate, true)}`;
  }, [day]);
  const relative = useCallback((target: string) => {
    const days = daysBetween(today, target);
    const format = new Intl.RelativeTimeFormat(dateLocale, { numeric: 'auto' });
    if (Math.abs(days) >= 60) return format.format(Math.round(days / 30), 'month');
    if (Math.abs(days) >= 14) return format.format(Math.round(days / 7), 'week');
    return format.format(days, 'day');
  }, [today, dateLocale]);

  // What citizens look for first: what runs now, what starts next, and the next key moment.
  const runningNow = activities.filter((item) => progressOf(item, today) === 'now');
  const comingNext = activities.filter((item) => item.startDate > today)[0] || null;
  const nextMilestone = milestones.find((item) => item.startDate >= today) || null;
  const completed = activities.filter((item) => progressOf(item, today) === 'done').length;
  const hiddenCount = pilotItems.filter((item) => !item.visible).length;

  // The activities grouped by Objective, in Objective order; items for the whole pilot come last.
  const groups = useMemo(() => {
    const map = new Map<string, { key: string; phaseNumber: number | null; items: TimelineItem[] }>();
    activities.forEach((item) => {
      const key = item.phaseNumber == null ? 'pilot' : String(item.phaseNumber);
      if (!map.has(key)) map.set(key, { key, phaseNumber: item.phaseNumber, items: [] });
      map.get(key)!.items.push(item);
    });
    return [...map.values()].sort((a, b) => (a.phaseNumber ?? 9) - (b.phaseNumber ?? 9));
  }, [activities]);

  // The groups open at first: the ones with something running now, or else the next one to start.
  const openGroups = useMemo(() => {
    if (expanded) return expanded;
    const live = groups.filter((group) => group.items.some((item) => progressOf(item, today) === 'now')).map((group) => group.key);
    if (live.length) return new Set(live);
    const next = groups.find((group) => group.items.some((item) => item.startDate > today));
    return new Set(next ? [next.key] : groups.slice(0, 1).map((group) => group.key));
  }, [expanded, groups, today]);
  const toggleGroup = (key: string) => {
    const next = new Set(openGroups);
    if (next.has(key)) next.delete(key); else next.add(key);
    setExpanded(next);
  };

  const groupName = (phaseNumber: number | null) => (phaseNumber == null
    ? t('timeline.wholePilot')
    : `${t('hub.phaseNumber', { phase: phaseNumber })} · ${t(`hub.phase${phaseNumber}` as TranslationKey)}`);

  const open = (item: TimelineItem) => {
    if (canManage && item.scope === 'pilot') setDialog({ item, defaults: { kind: item.kind, phaseNumber: item.phaseNumber } });
    else setViewing(item);
  };
  const add = (kind: TimelineKind, phaseNumber: number | null = null) => setDialog({ item: null, defaults: { kind, phaseNumber } });

  const importRoadmap = async () => {
    setBusy(true);
    try {
      await apiRequest(`/api/hub/initiatives/${initiativeId}/timeline/import`, { method: 'POST' });
      await load();
      setExpanded(null);
      toast.success(t('timeline.imported'));
    } catch (error) {
      toast.error(localizedApiError(t, error, 'timeline.importFailed'));
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await apiRequest(`/api/hub/timeline/${deleting.id}`, { method: 'DELETE' });
      await load();
      toast.success(t('timeline.deleted'));
      setDeleting(null);
      setDialog(null);
    } catch (error) {
      toast.error(localizedApiError(t, error, 'timeline.deleteFailed'));
    } finally {
      setBusy(false);
    }
  };

  const itemLabel = (item: TimelineItem) => {
    const status = item.kind === 'milestone' ? t('timeline.kind.milestone') : t(PROGRESS_KEYS[progressOf(item, today)]);
    const extra = [item.dateStatus !== 'scheduled' ? t(DATE_STATUS_KEYS[item.dateStatus]) : '', !item.visible ? t('timeline.hidden') : ''].filter(Boolean).join(', ');
    return `${t('timeline.itemLabel', { title: item.title, dates: range(item), status })}${extra ? `, ${extra}` : ''}`;
  };

  if (!data) {
    return (
      <section className="spice-card p-6 md:p-8" aria-labelledby="pilot-timeline-title" aria-busy={!loadFailed}>
        <h2 id="pilot-timeline-title" className="text-[20px] font-bold text-[#444]">{t('timeline.title')}</h2>
        {loadFailed ? (
          <div className="mt-4 flex flex-wrap items-center gap-3 text-[14px] text-[#8a3b2a]" role="alert">
            {t('timeline.loadFailed')}
            <button type="button" onClick={() => void load()} className="min-h-10 cursor-pointer border-2 border-[#444] px-4 text-[13px] font-semibold text-[#444]">{t('common.retry')}</button>
          </div>
        ) : (
          <div role="status" className="mt-6 space-y-3">
            <span className="sr-only">{t('timeline.loading')}</span>
            {[0, 1, 2].map((row) => <div key={row} className="h-8 animate-pulse rounded bg-[#f0f0f1] motion-reduce:animate-none" aria-hidden="true" />)}
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="spice-card overflow-hidden" aria-labelledby="pilot-timeline-title">
      <div className="p-6 pb-0 md:p-8 md:pb-0">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="max-w-2xl">
            <h2 id="pilot-timeline-title" className="flex items-center gap-2 text-[20px] font-bold text-[#444]">
              <Route size={20} className="text-[#ca7428]" aria-hidden="true" />{t('timeline.title')}
            </h2>
            <p className="mt-1 text-[14px] leading-relaxed text-[#666]">{t(canManage ? 'timeline.staffSubtitle' : 'timeline.subtitle')}</p>
          </div>
          {canManage && pilotItems.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => add('activity')} className="inline-flex min-h-11 cursor-pointer items-center gap-2 bg-[#f68b2c] px-4 text-[13px] font-bold text-white hover:bg-[#e07a20] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#444]">
                <Plus size={16} aria-hidden="true" />{t('timeline.addActivity')}
              </button>
              <button type="button" onClick={() => add('milestone')} className="inline-flex min-h-11 cursor-pointer items-center gap-2 border-2 border-[#ca7428] bg-white px-4 text-[13px] font-bold text-[#a85f20] hover:bg-[#fff4e9] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#444]">
                <Diamond size={15} aria-hidden="true" />{t('timeline.addMilestone')}
              </button>
            </div>
          )}
        </div>

        {pilotItems.length === 0 ? (
          <EmptyState
            canManage={canManage}
            canImport={data.access.canImport}
            busy={busy}
            onImport={() => void importRoadmap()}
            onAdd={() => add('activity')}
          />
        ) : (
          <>
            {/* At a glance: now, next, and the next milestone. */}
            <div className="mt-6 grid gap-3 md:grid-cols-3">
              <GlanceCard icon={<span className="relative flex h-2.5 w-2.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#2e6e45] opacity-50 motion-reduce:hidden" /><span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#2e6e45]" /></span>} label={t('timeline.now')}>
                {runningNow.length === 0 ? <p className="text-[14px] text-[#666]">{t('timeline.nothingNow')}</p> : (
                  <ul className="space-y-1.5">
                    {runningNow.slice(0, 2).map((item) => (
                      <li key={item.id}>
                        <button type="button" onClick={() => open(item)} className="block w-full cursor-pointer text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ca7428]">
                          <span className="block truncate text-[14px] font-bold text-[#333] hover:text-[#a85f20]">{item.title}</span>
                          <span className="block text-[12px] text-[#666]">{t('timeline.until', { date: day(item.endDate) })}</span>
                        </button>
                      </li>
                    ))}
                    {runningNow.length > 2 && <li className="text-[12px] font-semibold text-[#666]">{tp(runningNow.length - 2, { one: 'timeline.moreNow.one', other: 'timeline.moreNow.other' })}</li>}
                  </ul>
                )}
              </GlanceCard>
              <GlanceCard icon={<CalendarClock size={16} className="text-[#ca7428]" aria-hidden="true" />} label={t('timeline.next')}>
                {comingNext ? (
                  <button type="button" onClick={() => open(comingNext)} className="block w-full cursor-pointer text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ca7428]">
                    <span className="block truncate text-[14px] font-bold text-[#333] hover:text-[#a85f20]">{comingNext.title}</span>
                    <span className="block text-[12px] text-[#666]">{t('timeline.starts', { date: day(comingNext.startDate) })} · <span className="font-semibold text-[#8f4d18]">{relative(comingNext.startDate)}</span></span>
                  </button>
                ) : <p className="text-[14px] text-[#666]">{t('timeline.nothingNext')}</p>}
              </GlanceCard>
              <GlanceCard icon={<Flag size={16} className="text-[#a23b2a]" aria-hidden="true" />} label={t('timeline.nextMilestone')}>
                {nextMilestone ? (
                  <button type="button" onClick={() => open(nextMilestone)} className="block w-full cursor-pointer text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ca7428]">
                    <span className="block truncate text-[14px] font-bold text-[#333] hover:text-[#a85f20]">{nextMilestone.title}</span>
                    <span className="block text-[12px] text-[#666]">{day(nextMilestone.startDate, true)} · <span className="font-semibold text-[#8f4d18]">{relative(nextMilestone.startDate)}</span></span>
                  </button>
                ) : <p className="text-[14px] text-[#666]">{t('timeline.noMilestone')}</p>}
              </GlanceCard>
            </div>

            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1 sm:max-w-sm">
                <p className="text-[12px] font-semibold text-[#555]">{t('timeline.completedCount', { done: completed, total: activities.length })}</p>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#ececee]" aria-hidden="true">
                  <div className="h-full rounded-full bg-[#2e6e45]" style={{ width: `${activities.length ? (completed / activities.length) * 100 : 0}%` }} />
                </div>
                {canManage && hiddenCount > 0 && (
                  <p className="mt-2 inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#8a5b12]"><EyeOff size={13} aria-hidden="true" />{tp(hiddenCount, { one: 'timeline.hiddenCount.one', other: 'timeline.hiddenCount.other' })}</p>
                )}
              </div>
              <div role="group" aria-label={t('timeline.viewLabel')} className="inline-flex self-start rounded-md border-2 border-[#d5d6da] p-0.5 sm:self-auto">
                {(['chart', 'list'] as const).map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={view === option}
                    onClick={() => setView(option)}
                    className={`inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded px-3 text-[13px] font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#ca7428] ${view === option ? 'bg-[#444] text-white' : 'text-[#555] hover:bg-[#f4f4f4]'}`}
                  >
                    {option === 'chart' ? <ChartGantt size={15} aria-hidden="true" /> : <List size={15} aria-hidden="true" />}
                    {t(option === 'chart' ? 'timeline.viewChart' : 'timeline.viewList')}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </div>

      {pilotItems.length > 0 && (view === 'chart' ? (
        <GanttChart
          groups={groups}
          milestones={milestones}
          openGroups={openGroups}
          today={today}
          canManage={canManage}
          day={day}
          range={range}
          groupName={groupName}
          itemLabel={itemLabel}
          onToggle={toggleGroup}
          onOpen={open}
          onAdd={(phaseNumber) => add('activity', phaseNumber)}
          formatMonth={(date, withYear) => formatDate(date, withYear ? { month: 'short', year: 'numeric' } : { month: 'short' })}
        />
      ) : (
        <AgendaList items={items} today={today} canManage={canManage} range={range} relative={relative} groupName={groupName} onOpen={open} />
      ))}

      {pilotItems.length > 0 && <Legend canManage={canManage} />}

      {dialog && (
        <TimelineItemDialog
          initiativeId={initiativeId}
          item={dialog.item}
          defaults={dialog.defaults}
          onClose={() => setDialog(null)}
          onSaved={load}
          onDelete={(item) => setDeleting(item)}
        />
      )}
      {viewing && <DetailsDialog item={viewing} today={today} range={range} relative={relative} groupName={groupName} onClose={() => setViewing(null)} />}
      {deleting && (
        <ConfirmActionDialog
          title={t('timeline.deleteTitle')}
          body={t('timeline.deleteBody', { title: deleting.title })}
          confirmLabel={t('timeline.delete')}
          saving={busy}
          onConfirm={() => void confirmDelete()}
          onCancel={() => setDeleting(null)}
        />
      )}
    </section>
  );
}

function GlanceCard({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 rounded-md border border-[#e4e4e7] bg-[#fafafa] p-4">
      <p className="mb-2 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.06em] text-[#666]">{icon}{label}</p>
      {children}
    </div>
  );
}

function EmptyState({ canManage, canImport, busy, onImport, onAdd }: { canManage: boolean; canImport: boolean; busy: boolean; onImport: () => void; onAdd: () => void }) {
  const { t } = useI18n();
  if (!canManage) {
    return <p className="mb-8 mt-6 spice-card-dashed p-5 text-[14px] text-[#666]">{t('timeline.emptyCitizen')}</p>;
  }
  return (
    <div className="mb-8 mt-6 flex flex-col gap-5 rounded-md border-2 border-dashed border-[#f0c49a] bg-[#fffaf5] p-5 sm:flex-row sm:items-center sm:p-6">
      <span className="grid h-12 w-12 flex-none place-items-center rounded-full bg-[#fde3c9] text-[#a85f20]"><CalendarRange size={22} aria-hidden="true" /></span>
      <div className="flex-1">
        <h3 className="text-[16px] font-bold text-[#444]">{t('timeline.emptyStaffTitle')}</h3>
        <p className="mt-1 max-w-xl text-[14px] leading-relaxed text-[#666]">{t(canImport ? 'timeline.emptyStaffText' : 'timeline.emptyStaffTextNoRoadmap')}</p>
      </div>
      <div className="flex flex-col gap-2 sm:items-end">
        {canImport && (
          <button type="button" onClick={onImport} disabled={busy} className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 bg-[#f68b2c] px-4 text-[13px] font-bold text-white hover:bg-[#e07a20] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#444] disabled:cursor-wait disabled:opacity-60">
            <Route size={16} aria-hidden="true" />{busy ? t('common.saving') : t('timeline.import')}
          </button>
        )}
        <button type="button" onClick={onAdd} disabled={busy} className={`inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 px-4 text-[13px] font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#444] ${canImport ? 'border-2 border-[#ca7428] bg-white text-[#a85f20] hover:bg-[#fff4e9]' : 'bg-[#f68b2c] text-white hover:bg-[#e07a20]'}`}>
          <Plus size={16} aria-hidden="true" />{t('timeline.addActivity')}
        </button>
      </div>
    </div>
  );
}

interface GanttProps {
  groups: Array<{ key: string; phaseNumber: number | null; items: TimelineItem[] }>;
  milestones: TimelineItem[];
  openGroups: Set<string>;
  today: string;
  canManage: boolean;
  day: (value: string, withYear?: boolean) => string;
  range: (item: TimelineItem) => string;
  groupName: (phaseNumber: number | null) => string;
  itemLabel: (item: TimelineItem) => string;
  onToggle: (key: string) => void;
  onOpen: (item: TimelineItem) => void;
  onAdd: (phaseNumber: number | null) => void;
  formatMonth: (date: Date, withYear: boolean) => string;
}

/** The Gantt view: one row per activity under its Objective, milestones on top and a line for today. */
function GanttChart({ groups, milestones, openGroups, today, canManage, day, range, groupName, itemLabel, onToggle, onOpen, onAdd, formatMonth }: GanttProps) {
  const { t, tp } = useI18n();
  const scrollRef = useRef<HTMLDivElement>(null);

  // The chart spans whole months, from the first item (or today) to the last.
  const all = [...groups.flatMap((group) => group.items), ...milestones];
  const first = [today, ...all.map((item) => item.startDate)].sort()[0];
  const last = [today, ...all.map((item) => item.endDate)].sort().slice(-1)[0];
  const start = localDate(first.slice(0, 8) + '01');
  const endMonth = localDate(last);
  const end = new Date(endMonth.getFullYear(), endMonth.getMonth() + 1, 1);
  const startIso = isoDay(start);
  const totalDays = Math.max(1, daysBetween(startIso, isoDay(end)));
  const at = (value: string) => Math.min(100, Math.max(0, (daysBetween(startIso, value) / totalDays) * 100));
  const after = (value: string) => at(isoDay(new Date(localDate(value).getTime() + 86400000)));

  const months: Array<{ key: string; left: number; width: number; label: string }> = [];
  for (let cursor = new Date(start); cursor < end; cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1)) {
    const next = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
    const left = at(isoDay(cursor));
    months.push({ key: isoDay(cursor), left, width: at(isoDay(next)) - left || 100 - left, label: formatMonth(cursor, cursor.getMonth() === 0 || months.length === 0) });
  }
  const todayAt = at(today);

  // Opens with today in view on narrow screens.
  useEffect(() => {
    const element = scrollRef.current;
    if (!element || element.scrollWidth <= element.clientWidth) return;
    const timelineWidth = element.scrollWidth - LABEL_WIDTH;
    element.scrollLeft = Math.max(0, LABEL_WIDTH + (timelineWidth * todayAt) / 100 - element.clientWidth / 2);
  }, [todayAt]);

  const gridLines = (
    <div className="pointer-events-none absolute inset-0" aria-hidden="true">
      {months.map((month, index) => index > 0 && <span key={month.key} className="absolute inset-y-0 w-px bg-[#efeff1]" style={{ left: `${month.left}%` }} />)}
    </div>
  );
  const labelCell = 'sticky left-0 z-20 flex items-center border-r border-[#ececee] bg-white';

  return (
    <div className="mt-6 border-t border-[#ececee]">
      <p className="px-6 pt-3 text-[12px] text-[#777] md:hidden">{t('timeline.scrollHint')}</p>
      <div ref={scrollRef} className="overflow-x-auto" tabIndex={0} aria-label={t('timeline.chartLabel')}>
        <div className="relative min-w-[880px]" style={{ ['--label' as string]: `${LABEL_WIDTH}px` }}>
          {/* Month header */}
          <div className="grid border-b border-[#e4e4e7]" style={{ gridTemplateColumns: `${LABEL_WIDTH}px 1fr` }}>
            <div className={`${labelCell} h-14 items-end px-6 pb-2 text-[11px] font-bold uppercase tracking-[0.06em] text-[#777]`}>{t('timeline.activityColumn')}</div>
            <div className="relative h-14">
              {months.map((month) => (
                <span key={month.key} className="absolute top-0 flex h-full items-end border-l border-[#ececee] pb-2 pl-2 text-[11px] font-bold uppercase tracking-[0.04em] text-[#666]" style={{ left: `${month.left}%`, width: `${month.width}%` }}>
                  {month.label}
                </span>
              ))}
            </div>
          </div>

          {/* Milestones */}
          {milestones.length > 0 && (
            <div className="grid border-b border-[#ececee] bg-[#fdf6f5]" style={{ gridTemplateColumns: `${LABEL_WIDTH}px 1fr` }}>
              <div className={`${labelCell} h-12 gap-2 bg-[#fdf6f5] px-6 text-[13px] font-bold text-[#7a2f22]`}><Flag size={15} aria-hidden="true" />{t('timeline.milestones')}</div>
              <ul className="relative h-12">
                {gridLines}
                {milestones.map((item) => {
                  const done = item.startDate < today;
                  const left = at(item.startDate);
                  return (
                    <li key={item.id} className="group absolute top-1/2 -translate-x-1/2 -translate-y-1/2" style={{ left: `${left}%` }}>
                      <button type="button" onClick={() => onOpen(item)} aria-label={itemLabel(item)} className="grid h-8 w-8 cursor-pointer place-items-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ca7428]">
                        <span className={`block h-3.5 w-3.5 rotate-45 border-2 transition-transform group-hover:scale-125 ${item.scope === 'project' ? 'border-[#a23b2a]' : 'border-[#ca7428]'} ${done ? 'bg-white' : item.scope === 'project' ? 'bg-[#a23b2a]' : 'bg-[#f68b2c]'} ${!item.visible ? 'border-dashed opacity-60' : ''}`} />
                      </button>
                      <span role="tooltip" className={`pointer-events-none absolute top-full z-30 mt-1 hidden w-max max-w-[240px] rounded bg-[#333] px-2.5 py-1.5 text-[12px] leading-snug text-white shadow-lg group-focus-within:block group-hover:block ${left > 70 ? 'right-0' : left < 15 ? 'left-0' : 'left-1/2 -translate-x-1/2'}`}>
                        <strong className="block font-semibold">{item.title}</strong>{day(item.startDate, true)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* Activities by Objective */}
          {groups.map((group) => {
            const colour = objectiveColour(group.phaseNumber);
            const isOpen = openGroups.has(group.key);
            const groupStart = group.items.map((item) => item.startDate).sort()[0];
            const groupEnd = group.items.map((item) => item.endDate).sort().slice(-1)[0];
            const name = groupName(group.phaseNumber);
            return (
              <div key={group.key} className="border-b border-[#ececee]">
                <div className="grid" style={{ gridTemplateColumns: `${LABEL_WIDTH}px 1fr`, backgroundColor: `${colour.tint}66` }}>
                  <div className={`${labelCell} min-h-[60px] gap-1 py-1.5 pl-3 pr-2`} style={{ backgroundColor: colour.tint }}>
                    <button type="button" onClick={() => onToggle(group.key)} aria-expanded={isOpen} aria-label={t(isOpen ? 'timeline.collapseGroup' : 'timeline.expandGroup', { name })} className="flex min-h-10 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ca7428]">
                      {isOpen ? <ChevronDown size={16} className="flex-none" style={{ color: colour.text }} aria-hidden="true" /> : <ChevronRight size={16} className="flex-none" style={{ color: colour.text }} aria-hidden="true" />}
                      <span className="min-w-0">
                        <span className="block text-[13px] font-bold leading-snug" style={{ color: colour.text }}>{name}</span>
                        <span className="block text-[11px] text-[#666]">{tp(group.items.length, { one: 'timeline.activityCount.one', other: 'timeline.activityCount.other' })}</span>
                      </span>
                    </button>
                    {canManage && (
                      <button type="button" onClick={() => onAdd(group.phaseNumber)} aria-label={t('timeline.addToObjective', { name })} title={t('timeline.addToObjective', { name })} className="grid h-9 w-9 flex-none cursor-pointer place-items-center rounded text-[#666] hover:bg-white/70 hover:text-[#a85f20] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ca7428]">
                        <Plus size={16} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  <div className="relative min-h-[60px]">
                    {gridLines}
                    <span className="absolute top-1/2 h-5 -translate-y-1/2 rounded-full" style={{ left: `${at(groupStart)}%`, width: `${Math.max(0.6, after(groupEnd) - at(groupStart))}%`, backgroundColor: isOpen ? `${colour.bar}26` : `${colour.bar}59`, boxShadow: `inset 0 0 0 1px ${colour.bar}80` }} aria-hidden="true" />
                  </div>
                </div>
                {isOpen && (
                  <ul aria-label={name}>
                    {group.items.map((item) => {
                      const progress = progressOf(item, today);
                      const Icon = FORMAT_ICONS[item.format];
                      const left = at(item.startDate);
                      const width = Math.max(0.7, after(item.endDate) - left);
                      return (
                        <li key={item.id} className="group grid border-t border-[#f3f3f4] hover:bg-[#fafafa]" style={{ gridTemplateColumns: `${LABEL_WIDTH}px 1fr` }}>
                          <div className={`${labelCell} min-h-[46px] px-0 group-hover:bg-[#fafafa]`}>
                            <button type="button" onClick={() => onOpen(item)} aria-label={itemLabel(item)} className="flex h-full w-full min-w-0 cursor-pointer items-center gap-2.5 py-1.5 pl-6 pr-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#ca7428]">
                              <Icon size={15} className="flex-none text-[#888]" aria-hidden="true" />
                              <span className="min-w-0">
                                <span className={`flex items-center gap-1.5 text-[13px] font-semibold ${progress === 'done' ? 'text-[#777]' : 'text-[#333]'}`}>
                                  <span className="line-clamp-2">{item.title}</span>
                                  {!item.visible && <EyeOff size={12} className="flex-none text-[#8a5b12]" aria-hidden="true" />}
                                </span>
                                <span className="block truncate text-[11px] text-[#777]">{range(item)}{item.dateStatus !== 'scheduled' ? ` · ${t(DATE_STATUS_KEYS[item.dateStatus])}` : ''}</span>
                              </span>
                              {canManage && <Pencil size={13} className="ml-auto flex-none text-[#bbb] opacity-0 group-hover:opacity-100" aria-hidden="true" />}
                            </button>
                          </div>
                          <div className="relative min-h-[46px]">
                            {gridLines}
                            <button
                              type="button"
                              tabIndex={-1}
                              aria-hidden="true"
                              onClick={() => onOpen(item)}
                              title={`${item.title} · ${range(item)}`}
                              className={`absolute top-1/2 flex h-3.5 -translate-y-1/2 cursor-pointer items-center justify-end rounded-full transition-[filter] hover:brightness-95 ${progress === 'now' ? 'ring-2 ring-white ring-offset-1' : ''} ${!item.visible ? 'outline-dashed outline-2 outline-offset-2 outline-[#c9a36a]' : ''} ${item.dateStatus === 'approximate' ? 'opacity-80' : ''}`}
                              style={{ left: `${left}%`, width: `${width}%`, minWidth: 10, ...barStyle(item, progress), ...(progress === 'now' ? { ['--tw-ring-offset-color' as string]: objectiveColour(item.phaseNumber).bar } : {}) }}
                            >
                              {progress === 'done' && width > 2 && <Check size={10} strokeWidth={3} className="mr-1 text-white" />}
                              {item.dateStatus === 'recurring' && width > 2 && <Repeat size={10} strokeWidth={3} className="mr-1 text-white" />}
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}

          {/* Today */}
          <div className="pointer-events-none absolute bottom-0 top-0 z-10" style={{ left: `calc(${LABEL_WIDTH}px + (100% - ${LABEL_WIDTH}px) * ${todayAt / 100})` }} aria-hidden="true">
            <span className="absolute bottom-0 top-9 w-0.5 -translate-x-1/2 bg-[#2e6e45]" />
            <span className="absolute top-2 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#2e6e45] px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] text-white">{t('timeline.today')}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

interface AgendaProps {
  items: TimelineItem[];
  today: string;
  canManage: boolean;
  range: (item: TimelineItem) => string;
  relative: (value: string) => string;
  groupName: (phaseNumber: number | null) => string;
  onOpen: (item: TimelineItem) => void;
}

/** The list view, best on phones: what runs now, what is coming up, and what is already done. */
function AgendaList({ items, today, canManage, range, relative, groupName, onOpen }: AgendaProps) {
  const { t, formatDate } = useI18n();
  const now = items.filter((item) => item.kind === 'activity' && progressOf(item, today) === 'now');
  const upcoming = items.filter((item) => item.startDate > today || (item.kind === 'milestone' && item.startDate === today));
  const done = items.filter((item) => item.endDate < today).reverse();

  const card = (item: TimelineItem) => {
    const colour = objectiveColour(item.phaseNumber);
    const progress = progressOf(item, today);
    const Icon = item.kind === 'milestone' ? Diamond : FORMAT_ICONS[item.format];
    const date = localDate(item.startDate);
    return (
      <li key={item.id}>
        <button type="button" onClick={() => onOpen(item)} className={`flex w-full cursor-pointer items-start gap-4 rounded-md border bg-white p-4 text-left transition-colors hover:border-[#f0c49a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ca7428] ${!item.visible ? 'border-dashed border-[#c9a36a]' : 'border-[#e4e4e7]'}`}>
          <span className="grid w-12 flex-none place-items-center rounded-md py-1.5 text-center" style={{ backgroundColor: colour.tint, color: colour.text }} aria-hidden="true">
            <span className="text-[18px] font-bold leading-none">{date.getDate()}</span>
            <span className="mt-0.5 text-[10px] font-bold uppercase">{formatDate(date, { month: 'short' })}</span>
          </span>
          <span className="min-w-0 flex-1">
            <span className={`flex items-start gap-2 text-[15px] font-bold leading-snug ${progress === 'done' ? 'text-[#666]' : 'text-[#333]'}`}>
              <Icon size={15} className={`mt-0.5 flex-none ${item.kind === 'milestone' ? 'text-[#a23b2a]' : 'text-[#888]'}`} aria-hidden="true" />
              <span>{item.title}</span>
            </span>
            <span className="mt-1 block text-[13px] text-[#555]">{range(item)}{progress === 'upcoming' ? ` · ${relative(item.startDate)}` : ''}</span>
            <span className="mt-2 flex flex-wrap gap-1.5">
              <Chip style={{ backgroundColor: colour.tint, color: colour.text }}>{groupName(item.phaseNumber)}</Chip>
              {item.kind === 'activity' && <Chip>{t(FORMAT_KEYS[item.format])}</Chip>}
              {item.dateStatus !== 'scheduled' && <Chip tone="warn">{t(DATE_STATUS_KEYS[item.dateStatus])}</Chip>}
              {item.scope === 'project' && <Chip tone="project">{t('timeline.projectMilestone')}</Chip>}
              {canManage && !item.visible && <Chip tone="warn"><EyeOff size={11} aria-hidden="true" />{t('timeline.hidden')}</Chip>}
            </span>
            {item.audience && <span className="mt-2 block text-[12px] text-[#666]"><UsersRound size={12} className="mr-1 inline align-[-1px]" aria-hidden="true" />{item.audience}</span>}
          </span>
        </button>
      </li>
    );
  };

  return (
    <div className="mt-6 space-y-6 border-t border-[#ececee] bg-[#fbfbfb] p-4 sm:p-6 md:px-8">
      {now.length > 0 && (
        <section aria-labelledby="timeline-now-heading">
          <h3 id="timeline-now-heading" className="mb-3 flex items-center gap-2 text-[13px] font-bold uppercase tracking-[0.06em] text-[#2e6e45]"><span className="h-2 w-2 rounded-full bg-[#2e6e45]" aria-hidden="true" />{t('timeline.sectionNow')}</h3>
          <ul className="grid gap-3 lg:grid-cols-2">{now.map(card)}</ul>
        </section>
      )}
      <section aria-labelledby="timeline-upcoming-heading">
        <h3 id="timeline-upcoming-heading" className="mb-3 text-[13px] font-bold uppercase tracking-[0.06em] text-[#8f4d18]">{t('timeline.sectionUpcoming')}</h3>
        {upcoming.length ? <ul className="grid gap-3 lg:grid-cols-2">{upcoming.map(card)}</ul> : <p className="text-[14px] text-[#666]">{t('timeline.nothingNext')}</p>}
      </section>
      {done.length > 0 && (
        <details className="group">
          <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 text-[13px] font-bold uppercase tracking-[0.06em] text-[#666] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ca7428]">
            <ChevronRight size={15} className="transition-transform group-open:rotate-90" aria-hidden="true" />{t('timeline.sectionDoneCount', { count: done.length })}
          </summary>
          <ul className="mt-3 grid gap-3 lg:grid-cols-2">{done.map(card)}</ul>
        </details>
      )}
    </div>
  );
}

function Chip({ children, tone, style }: { children: ReactNode; tone?: 'warn' | 'project'; style?: CSSProperties }) {
  const toneClass = tone === 'warn' ? 'bg-[#fff3dc] text-[#7a4f0c]' : tone === 'project' ? 'bg-[#fbe9e6] text-[#7a2f22]' : 'bg-[#f0f0f2] text-[#555]';
  return <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${style ? '' : toneClass}`} style={style}>{children}</span>;
}

function Legend({ canManage }: { canManage: boolean }) {
  const { t } = useI18n();
  const swatch = 'inline-block h-2.5 w-6 rounded-full';
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-[#ececee] px-6 py-4 text-[12px] text-[#555] md:px-8">
      <span className="font-bold uppercase tracking-[0.06em] text-[#777]">{t('timeline.legend')}</span>
      {[2, 3, 4].map((phase) => (
        <span key={phase} className="inline-flex items-center gap-1.5"><span className={swatch} style={{ backgroundColor: objectiveColour(phase).bar }} aria-hidden="true" />{t('hub.phaseNumber', { phase })}</span>
      ))}
      <span className="inline-flex items-center gap-1.5"><span className={swatch} style={{ backgroundImage: `repeating-linear-gradient(135deg, #8d8e96 0 5px, #efeff1 5px 9px)`, boxShadow: 'inset 0 0 0 1.5px #8d8e96' }} aria-hidden="true" />{t('timeline.legendTbd')}</span>
      <span className="inline-flex items-center gap-1.5"><span className={swatch} style={{ backgroundColor: '#8d8e968c' }} aria-hidden="true" />{t('timeline.legendDone')}</span>
      <span className="inline-flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rotate-45 bg-[#a23b2a]" aria-hidden="true" />{t('timeline.projectMilestone')}</span>
      <span className="inline-flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rotate-45 bg-[#f68b2c]" aria-hidden="true" />{t('timeline.legendMilestone')}</span>
      {canManage && <span className="inline-flex items-center gap-1.5"><span className={`${swatch} outline-dashed outline-2 outline-offset-1 outline-[#c9a36a]`} aria-hidden="true" />{t('timeline.legendHidden')}</span>}
    </div>
  );
}

function DetailsDialog({ item, today, range, relative, groupName, onClose }: { item: TimelineItem; today: string; range: (item: TimelineItem) => string; relative: (value: string) => string; groupName: (phaseNumber: number | null) => string; onClose: () => void }) {
  const { t } = useI18n();
  const closeRef = useRef<HTMLButtonElement>(null);
  const progress = progressOf(item, today);
  const colour = objectiveColour(item.phaseNumber);
  const Icon = item.kind === 'milestone' ? Diamond : FORMAT_ICONS[item.format];

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const row = (label: string, value: ReactNode) => (
    <div className="grid gap-1 border-t border-[#efeff1] py-3 sm:grid-cols-[140px_1fr] sm:gap-4">
      <dt className="text-[12px] font-bold uppercase tracking-[0.05em] text-[#777]">{label}</dt>
      <dd className="text-[14px] text-[#333]">{value}</dd>
    </div>
  );

  return (
    <ModalPortal>
      <div className="fixed inset-0 z-[200] grid place-items-center overflow-y-auto overscroll-contain bg-black/55 p-3 sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
        <section role="dialog" aria-modal="true" aria-labelledby="timeline-details-title" className="relative my-auto w-full max-w-[520px] border-2 border-[#b2b2b8] bg-white shadow-2xl">
          <div className="h-2" style={{ backgroundColor: colour.bar }} aria-hidden="true" />
          <div className="p-5 sm:p-7">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.06em]" style={{ color: colour.text }}>
                  <Icon size={13} aria-hidden="true" />{item.kind === 'milestone' ? t(item.scope === 'project' ? 'timeline.projectMilestone' : 'timeline.kind.milestone') : t(PROGRESS_KEYS[progress])}
                </p>
                <h2 id="timeline-details-title" className="mt-1 text-[21px] font-bold leading-snug text-[#333]">{item.title}</h2>
              </div>
              <button ref={closeRef} type="button" onClick={onClose} aria-label={t('common.close')} className="grid h-10 w-10 flex-none cursor-pointer place-items-center text-[#666] hover:bg-[#f4f4f4] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ca7428]">
                <X size={20} aria-hidden="true" />
              </button>
            </div>
            {item.description && <p className="mt-3 text-[15px] leading-relaxed text-[#444]">{item.description}</p>}
            <dl className="mt-5">
              {row(t('timeline.details.when'), <>{range(item)}{progress === 'upcoming' && <span className="ml-1 font-semibold text-[#8f4d18]">· {relative(item.startDate)}</span>}{item.dateStatus !== 'scheduled' && <span className="mt-1 block text-[12px] font-semibold text-[#7a4f0c]">{t(DATE_STATUS_KEYS[item.dateStatus])}</span>}</>)}
              {row(t('timeline.details.objective'), groupName(item.phaseNumber))}
              {item.kind === 'activity' && row(t('timeline.details.how'), t(FORMAT_KEYS[item.format]))}
              {item.audience && row(t('timeline.details.who'), item.audience)}
            </dl>
            {item.scope === 'project' && <p className="mt-4 text-[12px] text-[#666]">{t('timeline.projectMilestoneHint')}</p>}
          </div>
        </section>
      </div>
    </ModalPortal>
  );
}
