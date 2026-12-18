import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CalendarRange, Diamond, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import ModalPortal from './ModalPortal';
import { useI18n } from '../context/I18nContext';
import type { TranslationKey } from '../i18n/translations';
import { ApiError, apiRequest, jsonBody } from '../lib/api';
import { localizedApiError } from '../lib/localizedApiError';
import {
  DATE_STATUS_KEYS, FORMAT_KEYS, TIMELINE_DATE_STATUSES, TIMELINE_FORMATS,
  type TimelineDateStatus, type TimelineFormat, type TimelineItem, type TimelineKind,
} from '../lib/timeline';

interface Props {
  initiativeId: number;
  /** The item to edit, or null to add one. */
  item: TimelineItem | null;
  /** The kind and Objective a new item starts with. */
  defaults: { kind: TimelineKind; phaseNumber: number | null };
  onClose: () => void;
  onSaved: () => Promise<void>;
  onDelete: (item: TimelineItem) => void;
}

const inputClass = 'mt-2 min-h-11 w-full rounded-md border-2 border-[#bfc0c5] bg-white px-3 text-[14px] font-normal text-[#333] focus:border-[#ca7428] focus:outline-none aria-[invalid=true]:border-red-600';
const labelClass = 'block text-[13px] font-bold text-[#444]';
const hintClass = 'mt-1 block text-[12px] font-normal leading-snug text-[#666]';

const FIELD_ERROR_KEYS: Record<string, TranslationKey> = {
  title: 'timeline.error.title',
  startDate: 'timeline.error.startDate',
  endDate: 'timeline.error.endDate',
  phaseNumber: 'timeline.error.phase',
};

/** Adds or edits one activity or milestone of the pilot timeline in a single short form. */
export default function TimelineItemDialog({ initiativeId, item, defaults, onClose, onSaved, onDelete }: Props) {
  const { t } = useI18n();
  const [kind, setKind] = useState<TimelineKind>(item?.kind || defaults.kind);
  const [title, setTitle] = useState(item?.title || '');
  const [phaseNumber, setPhaseNumber] = useState<string>(item ? String(item.phaseNumber ?? '') : String(defaults.phaseNumber ?? ''));
  const [startDate, setStartDate] = useState(item?.startDate || '');
  const [endDate, setEndDate] = useState(item?.endDate || '');
  const [format, setFormat] = useState<TimelineFormat>(item?.format || 'in_person');
  const [dateStatus, setDateStatus] = useState<TimelineDateStatus>(item?.dateStatus || 'scheduled');
  const [audience, setAudience] = useState(item?.audience || '');
  const [description, setDescription] = useState(item?.description || '');
  const [visible, setVisible] = useState(item ? item.visible : true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => { titleRef.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !saving) onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [saving, onClose]);

  const milestone = kind === 'milestone';

  const validate = () => {
    const next: Record<string, string> = {};
    if (title.trim().length < 3) next.title = 'required';
    if (!startDate) next.startDate = 'required';
    if (!milestone) {
      if (!endDate) next.endDate = 'required';
      else if (startDate && endDate < startDate) next.endDate = 'order';
    }
    return next;
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length) {
      document.getElementById(`timeline-${Object.keys(found)[0]}`)?.focus();
      return;
    }
    setSaving(true);
    const body = {
      kind, title: title.trim(), phaseNumber: phaseNumber === '' ? null : Number(phaseNumber), startDate,
      endDate: milestone ? startDate : endDate, format: milestone ? 'other' : format, dateStatus,
      audience: audience.trim(), description: description.trim(), visible,
    };
    try {
      if (item) await apiRequest(`/api/hub/timeline/${item.id}`, { method: 'PATCH', body: jsonBody(body) });
      else await apiRequest(`/api/hub/initiatives/${initiativeId}/timeline`, { method: 'POST', body: jsonBody(body) });
      await onSaved();
      toast.success(t(item ? 'timeline.saved' : milestone ? 'timeline.milestoneAdded' : 'timeline.activityAdded'));
      onClose();
    } catch (error) {
      if (error instanceof ApiError && error.fieldErrors) setErrors(error.fieldErrors);
      toast.error(localizedApiError(t, error, 'timeline.saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const errorFor = (key: string) => {
    if (!errors[key]) return null;
    // 'order' locally, or the server's message about an end date before the start date.
    const orderProblem = key === 'endDate' && (errors[key] === 'order' || errors[key].includes('before'));
    const message = orderProblem ? t('timeline.error.endOrder') : t(FIELD_ERROR_KEYS[key] || 'validation.invalidField');
    return <span id={`timeline-${key}-error`} className="mt-1 block text-[12px] font-semibold text-red-700" role="alert">{message}</span>;
  };
  const invalid = (key: string) => (errors[key] ? { 'aria-invalid': true as const, 'aria-describedby': `timeline-${key}-error` } : {});

  return (
    <ModalPortal>
      <div className="fixed inset-0 z-[200] grid place-items-center overflow-y-auto overscroll-contain bg-black/55 p-3 sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
        <form
          onSubmit={(event) => void submit(event)}
          noValidate
          role="dialog"
          aria-modal="true"
          aria-labelledby="timeline-dialog-title"
          className="relative my-auto w-full max-w-[620px] border-2 border-[#b2b2b8] bg-white shadow-2xl"
        >
          <header className="flex items-start justify-between gap-4 border-b border-[#e6e6e9] px-5 py-4 sm:px-7">
            <div>
              <h2 id="timeline-dialog-title" className="text-[20px] font-bold text-[#444]">
                {t(item ? (milestone ? 'timeline.editMilestone' : 'timeline.editActivity') : (milestone ? 'timeline.addMilestone' : 'timeline.addActivity'))}
              </h2>
              <p className="mt-1 text-[13px] text-[#666]">{t('timeline.dialogHint')}</p>
            </div>
            <button type="button" onClick={onClose} disabled={saving} aria-label={t('common.close')} className="grid h-10 w-10 flex-none cursor-pointer place-items-center text-[#666] hover:bg-[#f4f4f4] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ca7428]">
              <X size={20} aria-hidden="true" />
            </button>
          </header>

          <div className="grid gap-5 px-5 py-5 sm:grid-cols-2 sm:px-7">
            <fieldset className="sm:col-span-2">
              <legend className={labelClass}>{t('timeline.field.kind')}</legend>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {(['activity', 'milestone'] as TimelineKind[]).map((option) => {
                  const selected = kind === option;
                  return (
                    <label key={option} className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-md border-2 px-3 py-2 text-[14px] font-semibold transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[#ca7428] ${selected ? 'border-[#f68b2c] bg-[#fff6ee] text-[#8f4d18]' : 'border-[#d5d6da] text-[#444] hover:border-[#bfc0c5]'}`}>
                      <input type="radio" name="timeline-kind" value={option} checked={selected} onChange={() => setKind(option)} className="sr-only" />
                      {option === 'activity' ? <CalendarRange size={18} aria-hidden="true" /> : <Diamond size={18} aria-hidden="true" />}
                      <span>
                        {t(option === 'activity' ? 'timeline.kind.activity' : 'timeline.kind.milestone')}
                        <span className="block text-[11px] font-normal text-[#666]">{t(option === 'activity' ? 'timeline.kind.activityHint' : 'timeline.kind.milestoneHint')}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <div className="sm:col-span-2">
              <label htmlFor="timeline-title" className={labelClass}>{t('timeline.field.title')} <span aria-hidden="true">*</span></label>
              <input id="timeline-title" ref={titleRef} value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} className={inputClass} placeholder={t(milestone ? 'timeline.field.milestonePlaceholder' : 'timeline.field.titlePlaceholder')} {...invalid('title')} />
              {errorFor('title')}
            </div>

            <div>
              <label htmlFor="timeline-startDate" className={labelClass}>{t(milestone ? 'timeline.field.date' : 'timeline.field.start')} <span aria-hidden="true">*</span></label>
              <input id="timeline-startDate" type="date" value={startDate} onChange={(event) => { setStartDate(event.target.value); if (!endDate || endDate < event.target.value) setEndDate(event.target.value); }} className={inputClass} {...invalid('startDate')} />
              {errorFor('startDate')}
            </div>
            {!milestone ? (
              <div>
                <label htmlFor="timeline-endDate" className={labelClass}>{t('timeline.field.end')} <span aria-hidden="true">*</span></label>
                <input id="timeline-endDate" type="date" value={endDate} min={startDate || undefined} onChange={(event) => setEndDate(event.target.value)} className={inputClass} {...invalid('endDate')} />
                {errorFor('endDate')}
              </div>
            ) : <div className="hidden sm:block" />}

            <div>
              <label htmlFor="timeline-phaseNumber" className={labelClass}>{t('timeline.field.objective')}</label>
              <select id="timeline-phaseNumber" value={phaseNumber} onChange={(event) => setPhaseNumber(event.target.value)} className={inputClass} {...invalid('phaseNumber')}>
                <option value="">{t('timeline.wholePilot')}</option>
                {[1, 2, 3, 4, 5].map((phase) => (
                  <option key={phase} value={phase}>{t('hub.phaseNumber', { phase })}: {t(`hub.phase${phase}` as TranslationKey)}</option>
                ))}
              </select>
              {errorFor('phaseNumber')}
            </div>
            <div>
              <label htmlFor="timeline-dateStatus" className={labelClass}>{t('timeline.field.dateStatus')}</label>
              <select id="timeline-dateStatus" value={dateStatus} onChange={(event) => setDateStatus(event.target.value as TimelineDateStatus)} className={inputClass}>
                {TIMELINE_DATE_STATUSES.map((option) => <option key={option} value={option}>{t(DATE_STATUS_KEYS[option])}</option>)}
              </select>
            </div>

            {!milestone && (
              <>
                <div>
                  <label htmlFor="timeline-format" className={labelClass}>{t('timeline.field.format')}</label>
                  <select id="timeline-format" value={format} onChange={(event) => setFormat(event.target.value as TimelineFormat)} className={inputClass}>
                    {TIMELINE_FORMATS.map((option) => <option key={option} value={option}>{t(FORMAT_KEYS[option])}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="timeline-audience" className={labelClass}>{t('timeline.field.audience')}</label>
                  <input id="timeline-audience" value={audience} onChange={(event) => setAudience(event.target.value)} maxLength={240} className={inputClass} placeholder={t('timeline.field.audiencePlaceholder')} />
                </div>
              </>
            )}

            <div className="sm:col-span-2">
              <label htmlFor="timeline-description" className={labelClass}>{t('timeline.field.description')}</label>
              <span id="timeline-description-hint" className={hintClass}>{t('timeline.field.descriptionHint')}</span>
              <textarea id="timeline-description" value={description} onChange={(event) => setDescription(event.target.value)} maxLength={1200} rows={3} aria-describedby="timeline-description-hint" className="mt-2 w-full resize-y rounded-md border-2 border-[#bfc0c5] bg-white p-3 text-[14px] text-[#333] focus:border-[#ca7428] focus:outline-none" />
            </div>

            <label className="flex cursor-pointer items-start gap-3 rounded-md border border-[#e2e2e5] bg-[#fafafa] p-3 sm:col-span-2">
              <input type="checkbox" checked={visible} onChange={(event) => setVisible(event.target.checked)} className="mt-0.5 h-5 w-5 flex-none accent-[#ca7428]" />
              <span className="text-[14px] font-semibold text-[#444]">
                {t('timeline.field.visible')}
                <span className={hintClass}>{t('timeline.field.visibleHint')}</span>
              </span>
            </label>
          </div>

          <footer className="flex flex-col-reverse gap-3 border-t border-[#e6e6e9] px-5 py-4 sm:flex-row sm:items-center sm:px-7">
            {item && (
              <button type="button" onClick={() => onDelete(item)} disabled={saving} className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 px-3 text-[14px] font-semibold text-[#a23b2a] hover:bg-[#fdf0ee] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#a23b2a] sm:mr-auto">
                <Trash2 size={16} aria-hidden="true" />{t('timeline.delete')}
              </button>
            )}
            <button type="button" onClick={onClose} disabled={saving} className="min-h-11 cursor-pointer border-2 border-[#444] px-5 text-[14px] font-semibold text-[#444] hover:bg-[#f4f4f4] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ca7428] disabled:opacity-50 sm:ml-auto">
              {t('common.cancel')}
            </button>
            <button type="submit" disabled={saving} className="min-h-11 cursor-pointer bg-[#f68b2c] px-5 text-[14px] font-bold text-white hover:bg-[#e07a20] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#444] disabled:cursor-wait disabled:opacity-60">
              {saving ? t('common.saving') : t(item ? 'timeline.saveChanges' : milestone ? 'timeline.addMilestone' : 'timeline.addActivity')}
            </button>
          </footer>
        </form>
      </div>
    </ModalPortal>
  );
}
