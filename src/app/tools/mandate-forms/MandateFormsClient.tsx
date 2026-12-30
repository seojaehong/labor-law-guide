'use client';

import { useEffect, useState, type ReactNode } from 'react';
import SealMaker, { type StampChoice } from '@/components/seal/SealMaker';
import { recordBrowserToolUsage } from '@/lib/browser-tool-usage';
import { todayKst } from '@/lib/nhis-forms/dates';
import { COMWEL, FORM_IDS, NHIS, NPS, validate, type FormId, type MandateInput, type Party } from '@/lib/mandate-forms/fields';
import { toRemember } from '@/lib/mandate-forms/remember';
import { FIELD, FUND, NAMES, SEAL, UI } from './copy';
import styles from './MandateForms.module.css';

const STORAGE = 'mandate-forms.agency';
const emptyParty = (): Party => ({ mgmtNo: '', name: '', addr: '', owner: '', birth7: '' });
const initial: MandateInput = {
  forms: [...FORM_IDS], agency: emptyParty(), client: emptyParty(), signDate: '',
  insurances: { ei: true, ia: true }, accept: false,
};
type Role = 'agency' | 'client';
type Result = { form: FormId; pdf: Blob };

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
      <input type={type} aria-label={label} value={value ?? ''} autoComplete="off" placeholder={placeholder}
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
        {ids.length > 0 && <Field {...bind('mgmtNo')} numeric />}
        {(forms.includes(NHIS) || (client && forms.includes(COMWEL))) && <Field {...bind('tel')} type="tel" optional />}
        {(forms.includes(NPS) || (client && forms.includes(NHIS))) && <Field {...bind('bizNo')} numeric />}
        {forms.includes(NPS) && <Field {...bind('corpNo')} numeric optional />}
        {edi && <div className={styles.full}><Field {...bind('birth7')} numeric placeholder={UI.birthExample} /></div>}
      </div>
      {ids.length > 0 && (
        <details className={styles.overrides} open={ids.some(id => !!party.mgmtNoBy?.[id]) || undefined}>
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
  const response = await fetch(path, { mode: 'same-origin' });
  if (!response.ok) throw new Error('asset');
  return new Uint8Array(await response.arrayBuffer());
}

function download({ form, pdf }: Result, clientName: string) {
  const link = document.createElement('a');
  const url = URL.createObjectURL(pdf);
  link.download = NAMES[form] + '_' + clientName.trim().replace(/[\\/:*?"<>|]/g, '_') + '.pdf';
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
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const { forms, insurances } = input;
  const entrust = forms.includes(COMWEL);
  const agencyStamp = forms.includes(NPS) || (entrust && input.accept);

  useEffect(() => {
    // Resolve today's date and browser-only preferences after hydration.
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      const agency = emptyParty();
      try {
        const saved = localStorage.getItem(STORAGE);
        if (saved !== null) {
          Object.assign(agency, toRemember(JSON.parse(saved)));
          setRemember(true);
        }
      } catch {
        setStorageError(UI.storageFail);
      }
      const today = todayKst();
      setInput(current => ({ ...current, agency, signDate: today, startDate: today }));
    });
    return () => { active = false; };
  }, []);

  function clearResults() {
    setResults([]);
    setProblems([]);
  }

  function change(patch: Partial<MandateInput>) {
    clearResults();
    setInput(current => ({ ...current, ...patch }));
  }

  function persist(on: boolean, party: Party) {
    try {
      if (on) localStorage.setItem(STORAGE, JSON.stringify(toRemember(party)));
      else localStorage.removeItem(STORAGE);
      setRemember(on);
      setStorageError('');
    } catch {
      setStorageError(on ? UI.saveFail : UI.removeFail);
    }
  }

  function changeSeal(role: Role, value: StampChoice) {
    clearResults();
    setSeals(current => ({ ...current, [role]: value }));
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
    const issues = validate(input);
    for (const role of ['client', 'agency'] as const) {
      if (role === 'agency' && !agencyStamp) continue;
      if (seals[role].mode !== 'manual' && !seals[role].png) issues.push(UI[role] + ' · ' + SEAL.missing);
    }
    if (issues.length) {
      setProblems(issues);
      recordBrowserToolUsage('mandate-forms', 'error');
      return;
    }
    setBusy(true);
    try {
      const { buildForm, MandateError } = await import('@/lib/mandate-forms/build');
      const font = await readAsset('/fonts/llg-forms/LLGFormsSans-Regular.ttf');
      const stamps = { client: seals.client.png, agency: agencyStamp ? seals.agency.png : undefined };
      const ready: Result[] = [];
      for (const form of forms) {
        const formPdf = await readAsset(`/forms/mandate/${form}.pdf`);
        try {
          const { bytes } = await buildForm({ font, formPdf }, form, { ...input, stamps });
          ready.push({ form, pdf: new Blob([Uint8Array.from(bytes)], { type: 'application/pdf' }) });
        } catch (error) {
          if (!(error instanceof MandateError)) throw error;
          setProblems(error.problems.map(message => FUND[form] + ' · ' + message));
          recordBrowserToolUsage('mandate-forms', 'error');
          return;
        }
      }
      setResults(ready);
      recordBrowserToolUsage('mandate-forms', 'ok');
    } catch {
      setProblems([UI.failed]);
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
            <Check label={UI.remember} checked={remember} onChange={on => { clearResults(); persist(on, input.agency); }} />
            <p>{UI.storage}</p>
            {storageError && <p role="alert">{storageError}</p>}
          </Step>
          <Step n={3} title={UI.client}>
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
                <SealMaker key={JSON.stringify([input[role].owner, input[role].name])}
                  label={role === 'client' ? UI.clientSeal : UI.agencySeal} owner={input[role].owner} company={input[role].name}
                  value={seals[role]} onChange={value => changeSeal(role, value)} />
                {role === 'agency' && <p>{UI.agencyNote}</p>}
              </div>
            ))}
          </div>
        </Step>
        <button type="button" className={styles.generate} onClick={generate}>{busy ? UI.busy : UI.generate}</button>
      </fieldset>
      <section aria-live="polite" data-result>
        {problems.length > 0 && <div role="alert" className={styles.card}>
          <strong>{UI.fix}</strong>
          <ul>{problems.map((problem, i) => <li key={i}>{problem}</li>)}</ul>
        </div>}
        {results.length > 0 && <div className={styles.card}>
          <h2>{UI.results}</h2>
          <p>{UI.review}</p>
          {results.map(result => <div className={styles.result} key={result.form}>
            <strong>{NAMES[result.form]}</strong>
            <button className={styles.action} type="button" onClick={() => download(result, input.client.name)}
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
