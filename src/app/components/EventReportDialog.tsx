import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Check, Eye, FileText, FolderOpen, Info, Link2, Lock, Paperclip, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import ModalPortal from './ModalPortal';
import { useI18n } from '../context/I18nContext';
import type { TranslationKey } from '../i18n/translations';
import { ApiError, apiRequest, jsonBody } from '../lib/api';
import { type EventAttachment, type EventAttachmentKind, type EventSurvey, type HubEvent } from '../lib/events';

interface Props {
  event: HubEvent;
  /** The activities of the event, for their minutes, feedback and tool usability. */
  activities: Array<{ id: number; title: string }>;
  /** True when the event is being completed; false when its report is edited afterwards. */
  completing: boolean;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

type FieldKind = 'score' | 'percent' | 'count';
type SurveyKey = 'respondents' | 'influenceScore' | 'influenceBaseline' | 'accessibilityPct' | 'trustScore' | 'fairnessScore'
  | 'belongingPct' | 'feedbackInfluencedPct' | 'underrepresentedCount' | 'underrepresentedTotal' | 'validationPct';

interface SurveyField { key: SurveyKey; kind: FieldKind; labelKey: TranslationKey }
type IndicatorId = 'influence' | 'accessibility' | 'trust' | 'fairness' | 'belonging' | 'feedbackInfluenced' | 'underrepresented' | 'validation' | 'toolUsability';
interface Indicator { id: IndicatorId; titleKey: TranslationKey; badgeKey?: TranslationKey; fields: SurveyField[] }

const AVERAGE: TranslationKey = 'eventReport.field.average';
const PERCENT_4: TranslationKey = 'eventReport.field.percentAverage4';

/** The indicators of the post-event survey analysis, in the order of the SPICE event report template. */
const INDICATORS: Indicator[] = [
  { id: 'influence', titleKey: 'eventReport.survey.influence', fields: [
    { key: 'influenceScore', kind: 'score', labelKey: AVERAGE },
    { key: 'influenceBaseline', kind: 'score', labelKey: 'eventReport.field.baseline' },
  ] },
  { id: 'accessibility', titleKey: 'eventReport.survey.accessibility', fields: [{ key: 'accessibilityPct', kind: 'percent', labelKey: PERCENT_4 }] },
  { id: 'trust', titleKey: 'eventReport.survey.trust', fields: [{ key: 'trustScore', kind: 'score', labelKey: AVERAGE }] },
  { id: 'fairness', titleKey: 'eventReport.survey.fairness', fields: [{ key: 'fairnessScore', kind: 'score', labelKey: AVERAGE }] },
  { id: 'belonging', titleKey: 'eventReport.survey.belonging', fields: [{ key: 'belongingPct', kind: 'percent', labelKey: PERCENT_4 }] },
  { id: 'feedbackInfluenced', titleKey: 'eventReport.survey.feedbackInfluenced', badgeKey: 'eventReport.optionalBadge', fields: [
    { key: 'feedbackInfluencedPct', kind: 'percent', labelKey: 'eventReport.field.percent45' },
  ] },
  { id: 'underrepresented', titleKey: 'eventReport.survey.underrepresented', fields: [
    { key: 'underrepresentedCount', kind: 'count', labelKey: 'eventReport.field.groupCount' },
    { key: 'underrepresentedTotal', kind: 'count', labelKey: 'eventReport.field.groupTotal' },
  ] },
  { id: 'validation', titleKey: 'eventReport.survey.validation', badgeKey: 'eventReport.validationOnly', fields: [{ key: 'validationPct', kind: 'percent', labelKey: PERCENT_4 }] },
  { id: 'toolUsability', titleKey: 'eventReport.survey.toolUsability', fields: [] },
];

const SURVEY_KINDS: Record<SurveyKey, FieldKind> = Object.fromEntries([
  ['respondents', 'count'],
  ...INDICATORS.flatMap((indicator) => indicator.fields.map((item) => [item.key, item.kind])),
]) as Record<SurveyKey, FieldKind>;

const STEPS: Array<{ titleKey: TranslationKey; hintKey: TranslationKey; internal: boolean }> = [
  { titleKey: 'eventReport.step.public', hintKey: 'eventReport.section.publicHint', internal: false },
  { titleKey: 'eventReport.step.summary', hintKey: 'eventReport.section.internalHint', internal: true },
  { titleKey: 'eventReport.step.activities', hintKey: 'eventReport.step.activitiesHint', internal: true },
  { titleKey: 'eventReport.step.survey', hintKey: 'eventReport.surveyHint', internal: true },
  { titleKey: 'eventReport.step.annexes', hintKey: 'eventReport.step.annexesHint', internal: true },
];

/** The step that holds each field, so a server error opens the right step. */
function stepForField(key: string) {
  if (key === 'summaryScope') return 1;
  if (key.startsWith('survey.')) return 3;
  if (key === 'driveFolderUrl') return 4;
  return 0;
}

export const ATTACHMENT_KIND_KEYS: Record<EventAttachmentKind, TranslationKey> = {
  invitation: 'eventReport.annex.invitation',
  agenda: 'eventReport.annex.agenda',
  attendance: 'eventReport.annex.attendance',
  presentation: 'eventReport.annex.presentation',
  photo: 'eventReport.annex.photo',
  press: 'eventReport.annex.press',
};

const inputClass = 'mt-2 min-h-11 w-full rounded-md border-2 border-[#bfc0c5] bg-white px-3 text-[14px] font-normal focus:border-[#ca7428] focus:outline-none';
const textareaClass = 'mt-2 w-full resize-y rounded-md border-2 border-[#bfc0c5] bg-white p-3 text-[14px] font-normal focus:border-[#ca7428] focus:outline-none';
const labelClass = 'block text-[13px] font-bold text-[#444]';
const hintClass = 'mt-1 block text-[12px] font-normal text-[#666]';

const str = (value: unknown) => (value == null ? '' : String(value));

function percentage(part: string, total: string) {
  const a = Number(part);
  const b = Number(total);
  return part !== '' && total !== '' && Number.isFinite(a) && Number.isFinite(b) && b > 0 && a <= b ? Math.round((a / b) * 100) : null;
}

/** Marks a step as shown to citizens or kept internal to the Municipality and facilitators. */
function Visibility({ internal }: { internal?: boolean }) {
  const { t } = useI18n();
  return internal
    ? <span className="inline-flex items-center gap-1 rounded-full bg-[#eef0f3] px-2 py-0.5 text-[11px] font-bold text-[#555]"><Lock size={11} aria-hidden="true" />{t('eventReport.internal')}</span>
    : <span className="inline-flex items-center gap-1 rounded-full bg-[#eaf2e3] px-2 py-0.5 text-[11px] font-bold text-[#47662f]"><Eye size={11} aria-hidden="true" />{t('eventReport.public')}</span>;
}

/**
 * The "i" button of a survey indicator: the questions it uses, what to report and how to calculate
 * it, from the SPICE event report template. It opens on hover and on keyboard focus, and a click
 * keeps it open for touch screens. The panel spans the indicator's heading row, which is positioned.
 */
function IndicatorInfo({ id, title }: { id: IndicatorId; title: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const steps = t(`eventReport.info.${id}.calc` as TranslationKey).split('\n').filter(Boolean);
  return (
    <span className="group inline-flex">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(key) => { if (key.key === 'Escape' && open) { key.stopPropagation(); setOpen(false); } }}
        onBlur={() => setOpen(false)}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={t('eventReport.info.button', { indicator: title })}
        className="grid h-7 w-7 cursor-pointer place-items-center rounded-full text-[#31556f] hover:bg-[#e3edf5] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ca7428]"
      >
        <Info size={17} aria-hidden="true" />
      </button>
      <span
        id={panelId}
        role="note"
        className={`${open ? 'block' : 'hidden'} absolute inset-x-0 top-full z-30 mt-1 max-w-[460px] rounded-lg border border-[#c9d8e4] bg-white p-4 text-left text-[12px] font-normal leading-relaxed text-[#333] shadow-xl group-hover:block group-focus-within:block`}
      >
        <span className="block font-bold text-[#31556f]">{t('eventReport.info.questions')}</span>
        <span className="block">{t(`eventReport.info.${id}.questions` as TranslationKey)}</span>
        <span className="mt-2 block font-bold text-[#31556f]">{t('eventReport.info.report')}</span>
        <span className="block">{t(`eventReport.info.${id}.report` as TranslationKey)}</span>
        <span className="mt-2 block font-bold text-[#31556f]">{t('eventReport.info.calculate')}</span>
        <span className="mt-0.5 grid gap-1">
          {steps.map((line, index) => <span key={line} className="flex gap-1.5"><span className="font-bold tabular-nums">{index + 1}.</span><span>{line}</span></span>)}
        </span>
      </span>
    </span>
  );
}

/** The event report (SPICE Toolkit, Tool 17), filled in by the Municipality in five steps when an event ends. */
export default function EventReportDialog({ event, activities, completing, onClose, onSaved }: Props) {
  const { t } = useI18n();
  const report = event.report;
  const [step, setStep] = useState(0);
  const [form, setForm] = useState({
    date: (report?.date || event.startAt || '').slice(0, 10),
    location: report?.location || event.location || '',
    participants: str(report?.participants),
    shortArticle: report?.shortArticle || '',
    insights: report?.insights || '',
    summaryScope: report?.summaryScope || '',
  });
  const [notes, setNotes] = useState<Record<number, { minutes: string; feedback: string }>>(() => Object.fromEntries(activities.map((activity) => {
    const note = report?.activityNotes?.find((item) => item.activityId === activity.id);
    return [activity.id, { minutes: note?.minutes || '', feedback: note?.feedback || '' }];
  })));
  const [survey, setSurvey] = useState<Record<string, string>>(() => Object.fromEntries(
    [...Object.keys(SURVEY_KINDS), 'underrepresentedPct', 'link'].map((key) => [key, str(report?.survey?.[key as keyof EventSurvey])]),
  ));
  const [usability, setUsability] = useState<Record<number, { pct: string; respondents: string }>>(() => Object.fromEntries(activities.map((activity) => {
    const item = report?.survey?.toolUsability?.find((entry) => entry.activityId === activity.id);
    return [activity.id, { pct: str(item?.pct), respondents: str(item?.respondents) }];
  })));
  const [driveFolderUrl, setDriveFolderUrl] = useState(report?.driveFolderUrl || '');
  const [attachments, setAttachments] = useState<EventAttachment[]>(report?.attachments || []);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const firstFieldRef = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);

  useEffect(() => { firstFieldRef.current?.focus(); }, []);
  // Moving between steps brings the step's heading into focus for keyboard and screen-reader users.
  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    headingRef.current?.focus();
  }, [step]);
  useEffect(() => {
    const onKey = (keyEvent: KeyboardEvent) => { if (keyEvent.key === 'Escape' && !saving) onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [saving, onClose]);

  const field = (key: keyof typeof form) => ({
    id: `report-${key}`,
    value: form[key],
    onChange: (change: { target: { value: string } }) => setForm((current) => ({ ...current, [key]: change.target.value })),
    'aria-invalid': errors[key] ? true : undefined,
  });
  const errorText = (key: string, kind?: FieldKind | 'link' | 'summary' | 'countAboveTotal') => (errors[key]
    ? <span className="mt-1 block text-[12px] font-semibold text-red-700" role="alert">{t(kind ? `eventReport.error.${kind}` as TranslationKey : 'eventReport.fieldError')}</span>
    : null);

  const save = async (complete: boolean) => {
    setSaving(true);
    setErrors({});
    try {
      await apiRequest(`/api/hub/events/${event.id}`, {
        method: 'PATCH',
        body: jsonBody({
          ...(complete ? { status: 'completed' } : {}),
          report: {
            ...form,
            date: form.date || null,
            activityNotes: activities.map((activity) => ({ activityId: activity.id, ...notes[activity.id] })),
            survey: {
              ...survey,
              toolUsability: activities.map((activity) => ({ activityId: activity.id, ...usability[activity.id] })),
            },
            driveFolderUrl,
          },
        }),
      });
      await onSaved();
      toast.success(t(complete ? 'eventReport.completedToast' : 'eventReport.savedToast'));
      onClose();
    } catch (caught) {
      if (caught instanceof ApiError && caught.fieldErrors) {
        setErrors(caught.fieldErrors);
        setStep(Math.min(...Object.keys(caught.fieldErrors).map(stepForField)));
      }
      toast.error(caught instanceof ApiError && caught.code.startsWith('EVENT_REPORT') ? t('eventReport.fixFields') : t('common.error'));
    } finally {
      setSaving(false);
    }
  };

  const removeAnnex = async (attachment: EventAttachment) => {
    try {
      const result = await apiRequest<{ attachments: EventAttachment[] }>(`/api/hub/events/${event.id}/attachments/${attachment.id}`, { method: 'DELETE' });
      setAttachments(result.attachments);
    } catch {
      toast.error(t('common.error'));
    }
  };

  const numberInput = (key: string, kind: FieldKind, value: string, onChange: (value: string) => void, labelKey: TranslationKey, extra?: ReactNode) => (
    <label className={labelClass} htmlFor={`report-survey-${key}`}>{t(labelKey)}
      <input
        id={`report-survey-${key}`}
        type="number"
        inputMode="decimal"
        min={kind === 'score' ? 1 : 0}
        max={kind === 'score' ? 5 : kind === 'percent' ? 100 : undefined}
        step={kind === 'count' ? 1 : 0.1}
        className={inputClass}
        value={value}
        aria-invalid={errors[`survey.${key}`] ? true : undefined}
        onChange={(change) => onChange(change.target.value)}
      />
      {extra}
      {errorText(`survey.${key}`, key === 'underrepresentedCount' && Number(survey.underrepresentedCount) > Number(survey.underrepresentedTotal) ? 'countAboveTotal' : kind)}
    </label>
  );

  const surveyInput = (item: SurveyField) => numberInput(item.key, item.kind, survey[item.key], (value) => setSurvey((current) => ({ ...current, [item.key]: value })), item.labelKey);
  const underrepresentedShare = percentage(survey.underrepresentedCount, survey.underrepresentedTotal);
  const lastStep = step === STEPS.length - 1;

  const primaryButton = 'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-md bg-[#f68b2c] px-5 text-[14px] font-bold text-white hover:bg-[#e07a20] disabled:cursor-wait disabled:opacity-60';
  const secondaryButton = 'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-md border-2 border-[#ca7428] bg-white px-5 text-[14px] font-bold text-[#a85f20] hover:bg-[#fff4e9] disabled:opacity-60';
  const plainButton = 'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-md border-2 border-[#bfc0c5] bg-white px-4 text-[14px] font-semibold text-[#444] hover:border-[#444] disabled:opacity-50';

  return (
    <ModalPortal>
      <div className="fixed inset-0 z-[200] overflow-y-auto overscroll-contain bg-black/55 p-4" onMouseDown={(mouse) => { if (mouse.target === mouse.currentTarget && !saving) onClose(); }}>
        <section role="dialog" aria-modal="true" aria-labelledby="event-report-title" className="relative mx-auto my-6 w-full max-w-[900px] rounded-xl border border-[#b2b2b8] bg-white shadow-2xl">
          <header className="flex items-start justify-between gap-4 border-b border-[#e6e6e8] px-6 pb-4 pt-5">
            <div className="flex items-start gap-3">
              <span className="grid h-11 w-11 flex-none place-items-center rounded-full bg-[#fff0e2] text-[#ca7428]"><FileText size={21} aria-hidden="true" /></span>
              <div>
                <h2 id="event-report-title" className="text-[21px] font-bold text-[#444]">{t('eventReport.title', { event: event.title })}</h2>
                <p className="mt-0.5 text-[13px] leading-relaxed text-[#666]">{t('eventReport.intro')}</p>
              </div>
            </div>
            <button type="button" onClick={onClose} disabled={saving} className="grid h-10 w-10 flex-none cursor-pointer place-items-center rounded-md hover:bg-[#f4f4f4]" aria-label={t('common.close')}><X size={20} /></button>
          </header>

          {/* The steps: done steps show a tick; any step can be opened at any time. */}
          <nav aria-label={t('eventReport.stepsLabel')} className="border-b border-[#e6e6e8] px-6 py-3">
            <ol className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {STEPS.map((item, index) => {
                const current = index === step;
                const done = index < step;
                return (
                  <li key={item.titleKey}>
                    <button
                      type="button"
                      onClick={() => setStep(index)}
                      aria-current={current ? 'step' : undefined}
                      className={`flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] font-bold transition-colors ${current ? 'bg-[#fff0e1] text-[#8a4b16]' : 'text-[#555] hover:bg-[#f6f6f7]'}`}
                    >
                      <span className={`grid h-6 w-6 flex-none place-items-center rounded-full text-[12px] ${current ? 'bg-[#ca7428] text-white' : done ? 'bg-[#59713d] text-white' : 'border-2 border-[#bfc0c5] text-[#555]'}`}>
                        {done ? <Check size={13} aria-hidden="true" /> : index + 1}
                      </span>
                      <span className="min-w-0 truncate">{t(item.titleKey)}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>

          <div className="px-6 py-5">
            <p className="text-[12px] font-bold uppercase tracking-wide text-[#a85f20]">{t('events.stepOf', { step: step + 1, total: STEPS.length })}</p>
            <h3 ref={headingRef} tabIndex={-1} className="mt-0.5 flex flex-wrap items-center gap-2 text-[18px] font-bold text-[#333] outline-none">{t(STEPS[step].titleKey)}<Visibility internal={STEPS[step].internal} /></h3>
            <p className="mt-0.5 text-[13px] leading-relaxed text-[#666]">{t(STEPS[step].hintKey)}</p>

            <div className="mt-5">
              {step === 0 && (
                <div className="grid gap-4">
                  <div className="grid gap-4 sm:grid-cols-3">
                    <label className={labelClass} htmlFor="report-date">{t('eventReport.date')}<input ref={firstFieldRef} type="date" className={inputClass} {...field('date')} />{errorText('date')}</label>
                    <label className={labelClass} htmlFor="report-location">{t('eventReport.location')}<input className={inputClass} {...field('location')} /></label>
                    <label className={labelClass} htmlFor="report-participants">{t('eventReport.participants')} *<input type="number" min={0} inputMode="numeric" className={inputClass} {...field('participants')} />{errorText('participants')}</label>
                  </div>
                  <label className={labelClass} htmlFor="report-shortArticle">{t('eventReport.shortArticle')}
                    <span className={hintClass}>{t('eventReport.shortArticleHint')}</span>
                    <textarea rows={5} className={textareaClass} {...field('shortArticle')} />
                  </label>
                  <label className={labelClass} htmlFor="report-insights">{t('eventReport.insights')}
                    <textarea rows={3} className={textareaClass} {...field('insights')} />
                  </label>
                </div>
              )}

              {step === 1 && (
                <label className={labelClass} htmlFor="report-summaryScope">{t('eventReport.summaryScope')} *
                  <span className={hintClass}>{t('eventReport.summaryScopeHint')}</span>
                  <textarea rows={7} className={textareaClass} {...field('summaryScope')} />
                  {errorText('summaryScope', 'summary')}
                </label>
              )}

              {step === 2 && (
                activities.length === 0
                  ? <p className="rounded-lg bg-[#f7f7f8] p-4 text-[14px] text-[#555]">{t('eventReport.noActivities')}</p>
                  : (
                    <div className="grid gap-4">
                      {activities.map((activity, index) => (
                        <fieldset key={activity.id} className="rounded-lg border border-[#d9dadd] p-4">
                          <legend className="px-1 text-[15px] font-bold text-[#333]">
                            <span className="mr-2 text-[12px] font-bold uppercase tracking-wide text-[#a85f20]">{t('eventReport.activityOf', { number: index + 1, total: activities.length })}</span>
                            {activity.title}
                          </legend>
                          <div className="grid gap-3">
                            <label className={labelClass} htmlFor={`report-minutes-${activity.id}`}>{t('eventReport.minutes')}
                              <textarea id={`report-minutes-${activity.id}`} rows={3} className={textareaClass} value={notes[activity.id]?.minutes || ''} onChange={(change) => setNotes((current) => ({ ...current, [activity.id]: { ...current[activity.id], minutes: change.target.value } }))} />
                            </label>
                            <label className={labelClass} htmlFor={`report-feedback-${activity.id}`}>{t('eventReport.feedback')}
                              <textarea id={`report-feedback-${activity.id}`} rows={3} className={textareaClass} value={notes[activity.id]?.feedback || ''} onChange={(change) => setNotes((current) => ({ ...current, [activity.id]: { ...current[activity.id], feedback: change.target.value } }))} />
                            </label>
                          </div>
                        </fieldset>
                      ))}
                    </div>
                  )
              )}

              {step === 3 && (
                <div className="grid gap-4">
                  <div className="max-w-[340px]">
                    {numberInput('respondents', 'count', survey.respondents, (value) => setSurvey((current) => ({ ...current, respondents: value })), 'eventReport.survey.respondents', <span className={hintClass}>{t('eventReport.survey.respondentsHint')}</span>)}
                  </div>
                  {INDICATORS.map((indicator) => {
                    const title = t(indicator.titleKey);
                    return (
                      <section key={indicator.id} aria-labelledby={`indicator-${indicator.id}`} className="rounded-lg border border-[#d9dadd] p-4">
                        <div className="relative flex flex-wrap items-center gap-x-2 gap-y-1">
                          <h4 id={`indicator-${indicator.id}`} className="text-[15px] font-bold text-[#333]">{title}</h4>
                          <IndicatorInfo id={indicator.id} title={title} />
                          {indicator.badgeKey && <span className="rounded-full bg-[#fff0e1] px-2 py-0.5 text-[11px] font-bold text-[#8a4b16]">{t(indicator.badgeKey)}</span>}
                        </div>
                        {indicator.id === 'toolUsability' ? (
                          activities.length === 0
                            ? <p className="mt-2 text-[13px] text-[#666]">{t('eventReport.noActivities')}</p>
                            : (
                              <div className="mt-2 grid gap-3">
                                {activities.map((activity) => (
                                  <div key={activity.id} className="grid items-end gap-3 rounded-md bg-[#f7f7f8] p-3 sm:grid-cols-[minmax(0,1fr)_200px_200px]">
                                    <p className="self-center text-[14px] font-bold text-[#444]">{activity.title}</p>
                                    {numberInput(`toolUsability.${activity.id}.pct`, 'percent', usability[activity.id]?.pct || '', (value) => setUsability((current) => ({ ...current, [activity.id]: { ...current[activity.id], pct: value } })), PERCENT_4)}
                                    {numberInput(`toolUsability.${activity.id}.respondents`, 'count', usability[activity.id]?.respondents || '', (value) => setUsability((current) => ({ ...current, [activity.id]: { ...current[activity.id], respondents: value } })), 'eventReport.field.toolRespondents')}
                                  </div>
                                ))}
                              </div>
                            )
                        ) : (
                          <div className="mt-2 grid gap-3 sm:grid-cols-2">
                            {indicator.fields.map((item) => <div key={item.key}>{surveyInput(item)}</div>)}
                            {indicator.id === 'underrepresented' && underrepresentedShare != null && (
                              <p className="text-[13px] font-semibold text-[#47662f] sm:col-span-2">{t('eventReport.share', { percent: underrepresentedShare })}</p>
                            )}
                            {indicator.id === 'underrepresented' && underrepresentedShare == null && survey.underrepresentedPct && !survey.underrepresentedTotal && (
                              <p className="text-[13px] text-[#666] sm:col-span-2">{t('eventReport.share', { percent: survey.underrepresentedPct })}</p>
                            )}
                          </div>
                        )}
                      </section>
                    );
                  })}
                  <label className={labelClass} htmlFor="report-survey-link">{t('eventReport.survey.link')}
                    <input id="report-survey-link" type="url" className={inputClass} value={survey.link} placeholder={t('events.meetingLinksPlaceholder')} onChange={(change) => setSurvey((current) => ({ ...current, link: change.target.value }))} />
                    {errorText('survey.link', 'link')}
                  </label>
                </div>
              )}

              {step === 4 && (
                <div className="grid gap-5">
                  <div className="rounded-lg border border-[#c9d8e4] bg-[#f6f9fc] p-4">
                    <label className={labelClass} htmlFor="report-driveFolderUrl">
                      <span className="inline-flex items-center gap-2"><FolderOpen size={17} className="text-[#31556f]" aria-hidden="true" />{t('eventReport.driveFolder')}</span>
                      <span className={hintClass}>{t('eventReport.driveFolderHint')}</span>
                      <input id="report-driveFolderUrl" type="url" className={inputClass} value={driveFolderUrl} placeholder="https://drive.google.com/drive/folders/..." aria-invalid={errors.driveFolderUrl ? true : undefined} onChange={(change) => setDriveFolderUrl(change.target.value)} />
                      {errorText('driveFolderUrl', 'link')}
                    </label>
                    <ul className="mt-3 grid gap-1 text-[13px] text-[#444] sm:grid-cols-2">
                      {(['eventReport.drive.invitation', 'eventReport.drive.agenda', 'eventReport.drive.attendance', 'eventReport.drive.presentations', 'eventReport.drive.photos', 'eventReport.drive.press', 'eventReport.drive.rawData'] as TranslationKey[]).map((key) => (
                        <li key={key} className="flex items-start gap-2"><span className="mt-[7px] h-1.5 w-1.5 flex-none rounded-full bg-[#31556f]" aria-hidden="true" />{t(key)}</li>
                      ))}
                    </ul>
                  </div>

                  {attachments.length > 0 && (
                    <div>
                      <p className="text-[14px] font-bold text-[#444]">{t('eventReport.annex.earlier')}</p>
                      <ul className="mt-2 grid gap-2">
                        {attachments.map((attachment) => (
                          <li key={attachment.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-[#d9dadd] px-3 py-2 text-[13px]">
                            <span className="rounded-full bg-[#eef0f3] px-2 py-0.5 text-[11px] font-bold text-[#555]">{t(ATTACHMENT_KIND_KEYS[attachment.kind])}</span>
                            {attachment.hasFile
                              ? <a href={`/api/hub/events/${event.id}/attachments/${attachment.id}/file`} className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-[#a85f20] underline underline-offset-2"><Paperclip size={14} aria-hidden="true" /><span className="break-all">{attachment.title || attachment.fileName}</span></a>
                              : <a href={attachment.linkUrl || '#'} target="_blank" rel="noreferrer" className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-[#a85f20] underline underline-offset-2"><Link2 size={14} aria-hidden="true" /><span className="break-all">{attachment.title || attachment.linkUrl}</span></a>}
                            <button type="button" onClick={() => void removeAnnex(attachment)} className="ml-auto grid h-9 w-9 cursor-pointer place-items-center rounded-md text-red-800 hover:bg-red-50" aria-label={t('eventReport.annex.remove')}><Trash2 size={16} /></button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <footer className="flex flex-wrap items-center gap-3 border-t border-[#e6e6e8] px-6 py-4">
            {step > 0 ? (
              <button type="button" onClick={() => setStep(step - 1)} disabled={saving} className={plainButton}><ArrowLeft size={16} aria-hidden="true" />{t('events.back')}</button>
            ) : (
              <button type="button" onClick={onClose} disabled={saving} className={plainButton}>{t('common.cancel')}</button>
            )}
            <span className="flex-1" />
            {completing ? (
              <>
                <button type="button" onClick={() => void save(false)} disabled={saving} className={secondaryButton}>{t('eventReport.saveForLater')}</button>
                {lastStep
                  ? <button type="button" onClick={() => void save(true)} disabled={saving} className={primaryButton}>{saving ? t('common.saving') : t('eventReport.completeAndSave')}</button>
                  : <button type="button" onClick={() => setStep(step + 1)} disabled={saving} className={primaryButton}>{t('events.next')}<ArrowRight size={16} aria-hidden="true" /></button>}
              </>
            ) : (
              <>
                {!lastStep && <button type="button" onClick={() => setStep(step + 1)} disabled={saving} className={secondaryButton}>{t('events.next')}<ArrowRight size={16} aria-hidden="true" /></button>}
                <button type="button" onClick={() => void save(false)} disabled={saving} className={primaryButton}>{saving ? t('common.saving') : t('eventReport.save')}</button>
              </>
            )}
          </footer>
        </section>
      </div>
    </ModalPortal>
  );
}
