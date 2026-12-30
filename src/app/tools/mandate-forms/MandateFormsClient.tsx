'use client';

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import SealMaker, { type StampChoice } from '@/components/seal/SealMaker';
import { recordBrowserToolUsage } from '@/lib/browser-tool-usage';
import { todayKst } from '@/lib/nhis-forms/dates';
import {
  COMWEL, FORM_IDS, NHIS, NPS, newClientFields, pdfFileName, usesAgencyStamp, validate,
  type FormId, type MandateInput, type Party,
} from '@/lib/mandate-forms/fields';
import { readRemembered, saveRemembered, STORAGE } from '@/lib/mandate-forms/remember';
import { FIELD, FUND, NAMES, SEAL, UI } from './copy';
import styles from './MandateForms.module.css';

const emptyParty = (): Party => ({ mgmtNo: '', name: '', addr: '', owner: '', birth7: '' });
const initial: MandateInput = {
  forms: [...FORM_IDS], agency: emptyParty(), ...newClientFields(), signDate: '',
  insurances: { ei: true, ia: true }, accept: false,
};
type Role = 'agency' | 'client';
type Result = { form: FormId; pdf: Blob; filename: string };

function inputProblems(input: MandateInput, seals: Record<Role, StampChoice>) {
  const issues = validate(input);
  for (const role of ['client', 'agency'] as const) {
    if (role === 'agency' && !usesAgencyStamp(input)) continue;
    if (seals[role].mode !== 'manual' && !seals[role].png) issues.push(UI[role] + ' · ' + SEAL.missing);
  }
  return issues;
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return <section className={styles.card} aria-labelledby={`mandate-step-${n}`}>
    <h2 id={`mandate-step-${n}`}><span aria-hidden>{n}</span>{title}</h2>
    {children}
  </section>;
}

function Field({ label, value, onChange, optional, placeholder, type = 'text', numeric }: {
  label: string; value?: string; onChange: (v: string) => void; optional?: boolean;
  placeholder?: string; type?: 'text' | 'date' | 'tel'; numeric?: boolean;
}) {
  return (
    <label>{label}{optional && <small aria-hidden>{UI.optional}</small>}
      <input type={type} aria-required={!optional} aria-label={label} value={value ?? ''} autoComplete="off" placeholder={placeholder}
        inputMode={numeric ? 'numeric' : undefined} onChange={e => onChange(e.target.value)} />
    </label>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return <label className={styles.check}>
    <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} />{label}
  </label>;
}

function PartyFields({ input, role, update }: { input: MandateInput; role: Role; update: (party: Party) => void }) {
  const [expanded, setExpanded] = useState<boolean>();
  const party = input[role];
  const client = role === 'client';
  const { forms } = input;
  const ids = forms.filter(id => client || id !== COMWEL);
  const edi = forms.includes(NHIS) || forms.includes(NPS);
  const detail = client || edi || (forms.includes(COMWEL) && input.accept);
  const bind = (key: Exclude<keyof Party, 'mgmtNoBy'>) => ({
    label: !client && key === 'name' ? FIELD.agencyName : FIELD[key],
    value: party[key], onChange: (value: string) => update({ ...party, [key]: value }),
  });
  return (
    <>
      <div className={styles.grid}>
        <Field {...bind('name')} />
        {detail && <Field {...bind('owner')} />}
        {detail && <div className={styles.full}><Field {...bind('addr')} /></div>}
        {ids.length > 0 && <Field {...bind('mgmtNo')} numeric optional={ids.every(id => !!party.mgmtNoBy?.[id]?.trim())} />}
        {(forms.includes(NHIS) || (client && forms.includes(COMWEL))) && <Field {...bind('tel')} type="tel" optional />}
        {(forms.includes(NPS) || (client && forms.includes(NHIS))) && <Field {...bind('bizNo')} numeric />}
        {forms.includes(NPS) && <Field {...bind('corpNo')} numeric optional />}
        {edi && <div className={styles.full}><Field {...bind('birth7')} numeric placeholder={UI.birthExample} /></div>}
      </div>
      {ids.length > 0 && (
        <details className={styles.overrides} open={expanded ?? ids.some(id => !!party.mgmtNoBy?.[id])}
          onToggle={event => setExpanded(event.currentTarget.open)}>
          <summary>{UI.override}</summary>
          <p>{UI.fallback}</p>
          <div className={styles.grid}>
            {ids.map(id => <Field key={id} label={`${FUND[id]} ${FIELD.mgmtNo}`} value={party.mgmtNoBy?.[id]} numeric optional
              onChange={value => update({ ...party, mgmtNoBy: { ...party.mgmtNoBy, [id]: value } })} />)}
          </div>
        </details>
      )}
    </>
  );
}

async function readAsset(path: string) {
  const response = await fetch(path, { mode: 'same-origin', signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error('asset');
  return new Uint8Array(await response.arrayBuffer());
}

function download({ pdf, filename }: Result) {
  const link = document.createElement('a');
  const url = URL.createObjectURL(pdf);
  link.download = filename;
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export default function MandateFormsClient() {
  const [input, setInput] = useState(initial);
  const [remember, setRemember] = useState(false);
  const [storageError, setStorageError] = useState('');
  const [seals, setSeals] = useState<Record<Role, StampChoice>>({ client: { mode: 'manual' }, agency: { mode: 'manual' } });
  const [results, setResults] = useState<Result[]>([]);
  const [failure, setFailure] = useState<{ messages?: string[]; checkText?: (next: MandateInput) => string[] } | null>(null);
  const problems = failure ? failure.messages ?? inputProblems(input, seals).concat(failure.checkText?.(input) ?? []) : [];
  const errorList = useRef<HTMLDivElement>(null);
  const revision = useRef(0);
  const usesAgencySeal = useRef(false);
  const [clientReset, setClientReset] = useState(0);
  const [busy, setBusy] = useState(false);
  const { forms, insurances } = input;
  const entrust = forms.includes(COMWEL);
  const agencyStamp = usesAgencyStamp(input);

  useLayoutEffect(() => {
    if (failure) errorList.current?.focus();
  }, [failure]);

  useEffect(() => {
    // Resolve today's date and browser-only preferences after hydration.
    let active = true;
    function onStorage(event: StorageEvent) {
      if ((event.key === STORAGE || event.key === null) && event.newValue === null) setRemember(false);
    }
    window.addEventListener('storage', onStorage);
    queueMicrotask(() => {
      if (!active) return;
      const agency = emptyParty();
      try {
        const saved = readRemembered(localStorage);
        if (saved) Object.assign(agency, saved);
        setRemember(saved !== null);
      } catch {
        setStorageError(UI.storageFail);
      }
      const today = todayKst();
      setInput(current => ({ ...current, agency, signDate: today, startDate: today }));
    });
    return () => {
      active = false;
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  function clearResults() {
    revision.current++;
    setResults([]);
    setFailure(current => current?.messages ? null : current);
  }

  function change(patch: Partial<MandateInput>) {
    clearResults();
    setInput(current => ({ ...current, ...patch }));
  }

  function persist(on: boolean, party: Party, optIn = false) {
    try {
      if (!on) localStorage.removeItem(STORAGE);
      setRemember(on && saveRemembered(localStorage, party, optIn));
      setStorageError('');
    } catch {
      setStorageError(on ? UI.saveFail : UI.removeFail);
    }
  }

  function changeSeal(role: Role, value: StampChoice) {
    // An upload may finish after the selected forms have changed.
    if (role === 'client' || usesAgencySeal.current) clearResults();
    setSeals(current => ({ ...current, [role]: value }));
  }

  function resetClient() {
    change(newClientFields());
    setFailure(null);
    setClientReset(n => n + 1);
    setSeals(current => ({ ...current, client: { mode: 'manual' } }));
  }

  function updateParty(role: Role, party: Party) {
    if (role === 'agency' && remember) persist(true, party);
    if (party.owner !== input[role].owner || party.name !== input[role].name) {
      changeSeal(role, { mode: seals[role].mode });
    }
    change({ [role]: party });
  }

  async function generate() {
    clearResults();
    const current = revision.current;
    usesAgencySeal.current = agencyStamp;
    if (inputProblems(input, seals).length) {
      setFailure({});
      recordBrowserToolUsage('mandate-forms', 'error');
      return;
    }
    setFailure(null);
    setBusy(true);
    try {
      const { buildForm, MandateError } = await import('@/lib/mandate-forms/build');
      const font = await readAsset('/fonts/llg-forms/LLGFormsSans-Regular.ttf');
      const stamps = { client: seals.client.png, agency: agencyStamp ? seals.agency.png : undefined };
      const ready: Result[] = [];
      const messages: string[] = [];
      const checks: ((next: MandateInput) => string[])[] = [];
      for (const form of forms) {
        if (current !== revision.current) return;
        const formPdf = await readAsset(`/forms/mandate/${form}.pdf`);
        try {
          const { bytes } = await buildForm({ font, formPdf }, form, { ...input, stamps });
          ready.push({ form, filename: pdfFileName(form, input.client.name), pdf: new Blob([Uint8Array.from(bytes)], { type: 'application/pdf' }) });
        } catch (error) {
          if (!(error instanceof MandateError)) throw error;
          const prefix = (message: string) => FUND[form] + ' · ' + message;
          const { checkText } = error;
          messages.push(...error.problems.map(prefix));
          if (checkText) checks.push(next => checkText(next).map(prefix));
        }
      }
      if (current !== revision.current) return;
      if (messages.length) {
        // Text problems can be re-checked while typing; any other problem needs a new attempt.
        const live = checks.flatMap(check => check(input)).length === messages.length;
        setFailure(live ? { checkText: next => checks.flatMap(check => check(next)) } : { messages });
        recordBrowserToolUsage('mandate-forms', 'error');
        return;
      }
      setResults(ready);
      recordBrowserToolUsage('mandate-forms', 'ok');
    } catch {
      if (current !== revision.current) return;
      setFailure({ messages: [UI.failed] });
      recordBrowserToolUsage('mandate-forms', 'error');
    } finally {
      setBusy(false);
    }
  }

  const bind = (key: 'workers' | 'bizType' | 'startDate' | 'signDate' | 'nhisBranch' | 'npsBranch') => ({
    label: FIELD[key], value: input[key], optional: key !== 'signDate', onChange: (value: string) => change({ [key]: value }),
  });

  return (
    <div className={styles.root} data-mandate-forms>
      <p className={styles.privacy}>{UI.privacy}</p>
      <fieldset disabled={busy} className={styles.steps}>
        <Step n={1} title={UI.choose}>
          <div className={styles.forms}>
            {FORM_IDS.map(id => <Check key={id} checked={forms.includes(id)} label={NAMES[id]}
              onChange={on => change({ forms: FORM_IDS.filter(f => f === id ? on : forms.includes(f)) })} />)}
          </div>
          {entrust && (
            <>
              <div className={styles.inline} role="group" aria-label={UI.insurances}>
                <strong>{UI.insurances}</strong>
                {(['ei', 'ia'] as const).map(key => <Check key={key} label={UI[key]} checked={insurances[key]}
                  onChange={on => change({ insurances: { ...insurances, [key]: on } })} />)}
              </div>
              <Check label={UI.accept} checked={input.accept} onChange={accept => change({ accept })} />
              <p>{UI.acceptHint}</p>
            </>
          )}
        </Step>
        <div className={styles.pair}>
          <Step n={2} title={UI.agency}>
            <PartyFields role="agency" input={input} update={party => updateParty('agency', party)} />
            <Check label={UI.remember} checked={remember} onChange={on => persist(on, input.agency, true)} />
            <p>{UI.storage}</p>
            {storageError && <p role="alert">{storageError}</p>}
          </Step>
          <Step n={3} title={UI.client}>
            <button type="button" className={styles.action} style={{ marginBottom: 12 }} onClick={resetClient}>{UI.resetClient}</button>
            <PartyFields role="client" input={input} update={party => updateParty('client', party)} />
            {entrust && <div className={styles.grid}>
              <Field {...bind('workers')} numeric />
              <Field {...bind('bizType')} />
            </div>}
          </Step>
        </div>
        <Step n={4} title={UI.date}>
          <div className={styles.grid}>
            <Field {...bind('signDate')} type="date" />
            {entrust && <Field {...bind('startDate')} type="date" />}
            {forms.includes(NHIS) && <Field {...bind('nhisBranch')} placeholder={UI.branchExample} />}
            {forms.includes(NPS) && <Field {...bind('npsBranch')} placeholder={UI.branchExample} />}
          </div>
          {(forms.includes(NHIS) || forms.includes(NPS)) && <p>{UI.dateHint}</p>}
        </Step>
        <Step n={5} title={UI.stamp}>
          <p>{UI.consent}</p>
          <div className={styles.pair}>
            {(['client', 'agency'] as const).map(role => (
              <div key={role}>
                <SealMaker key={JSON.stringify([input[role].owner, input[role].name, role === 'client' && clientReset])}
                  label={role === 'client' ? UI.clientSeal : UI.agencySeal} owner={input[role].owner} company={input[role].name}
                  required={role === 'client' || agencyStamp} value={seals[role]} onChange={value => changeSeal(role, value)} />
                {role === 'agency' && <p>{UI.agencyNote}</p>}
              </div>
            ))}
          </div>
        </Step>
        <button type="button" className={styles.generate} onClick={generate}>{busy ? UI.busy : UI.generate}</button>
      </fieldset>
      <section aria-live="polite" data-result>
        {problems.length > 0 && <div role="alert" tabIndex={-1} ref={errorList} className={styles.card}>
          <strong>{UI.fix}</strong>
          <ul>{problems.map((problem, i) => <li key={i}>{problem}</li>)}</ul>
        </div>}
        {results.length > 0 && <div className={styles.card}>
          <h2>{UI.results}</h2>
          <p>{UI.review}</p>
          {results.map(result => <div className={styles.result} key={result.form}>
            <strong>{NAMES[result.form]}</strong>
            <button className={styles.action} type="button" onClick={() => download(result)}
              aria-label={NAMES[result.form] + ' ' + UI.download}>{UI.download}</button>
          </div>)}
        </div>}
      </section>
      <aside className={styles.submit}>
        <h2>{UI.submit}</h2>
        <ul>
          {entrust && <li>{UI.comwel}</li>}
          {(forms.includes(NHIS) || forms.includes(NPS)) && <li>{UI.edi}</li>}
          {forms.includes(NPS) && <li><strong>{UI.pension}</strong></li>}
        </ul>
      </aside>
    </div>
  );
}
