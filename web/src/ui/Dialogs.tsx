import { signal } from '@preact/signals';
import type { JSX } from 'preact';
import { useEffect } from 'preact/hooks';
import { addDialogs } from '../dialogs';
import { currentView, galaxyId, snap } from '../store';
import { post } from '../api';
import { confirmStep } from '../actions';
import { todoToTask } from '../actions';
import { armed } from '../store';
import { t } from '../i18n';
import { toast } from '../toast';
import { Gl } from './Gl';
import { loadModels, modelList } from './Todo';
import { AddUniverse } from './AddUniverse';
import { Coach, FirstRun } from './FirstRun';
import './dialogs.css';

const gTarget = signal('');
const gLabel = signal('');
const gBusy = signal(false);
const gCmd = signal('');

function AddGalaxy(): JSX.Element | null {
  if (!addDialogs.galaxy.value) return null;
  const key = 'add-galaxy';
  const on = armed.value?.key === key;
  const valid = /^[A-Za-z0-9._@:-]+$/.test(gTarget.value.trim());
  const submit = (): void => {
    if (!valid) return;
    confirmStep(key, async () => {
      gBusy.value = true;
      try {
        const r = await post<{ ok: boolean; label: string; command: string }>('/api/galaxy/add', { target: gTarget.value.trim(), label: gLabel.value.trim() || undefined, confirm: true });
        gCmd.value = r.command;
        toast(t('galaxy.addOpened'));
      } catch (e) {
        toast((e as Error).message, { icon: 'failed' });
      } finally { gBusy.value = false; }
    });
  };
  return (
    <div class="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) addDialogs.galaxy.value = false; }}>
      <section class="panel dlg" id="addg" role="dialog" aria-label={t('galaxy.addTitle')}>
        <header><b>{t('galaxy.addTitle')}</b><button class="btn icon sm" type="button" aria-label={t('close')} onClick={() => { addDialogs.galaxy.value = false; }}><Gl n="close" /></button></header>
        <div class="bd">
          <p class="hint">{t('galaxy.addHint')}</p>
          <label>{t('galaxy.addTarget')}<input class="field" id="g-target" value={gTarget.value} placeholder="user@host" autoFocus onInput={(e) => { gTarget.value = (e.target as HTMLInputElement).value; }} /></label>
          <label>{t('galaxy.addLabel')}<input class="field" id="g-label" value={gLabel.value} placeholder={t('galaxy.addLabelPh')} onInput={(e) => { gLabel.value = (e.target as HTMLInputElement).value; }} /></label>
          <p class="hint">{t('galaxy.addKeys')}</p>
          {gCmd.value && <p class="hint">{t('galaxy.addRan')} <code>{gCmd.value}</code></p>}
          <div class="act">
            <button class={`btn primary ${on ? 'arm' : ''}`} type="button" id="g-go" disabled={!valid || gBusy.value} onClick={submit}>{on ? t('galaxy.addConfirm') : t('galaxy.addGo')}</button>
            <button class="btn" type="button" onClick={() => { addDialogs.galaxy.value = false; }}>{t('cancel')}</button>
          </div>
        </div>
      </section>
    </div>
  );
}

const popProgram = signal('claude');
const popModel = signal('');

/** Dropping a list item on a universe: which project, which program and which model. */
function TodoPopover(): JSX.Element | null {
  const p = addDialogs.popover.value;
  const projects = currentView.value.projects;
  const list = modelList.value;
  const item = snap.value?.todo.find((x) => x.id === p?.id);
  useEffect(() => { if (p) void loadModels(popProgram.value); }, [p?.id, popProgram.value]);
  if (!p) return null;
  const go = async (): Promise<void> => {
    const agent = popModel.value.trim() ? (popModel.value.includes('/') ? popModel.value.trim() : `${popProgram.value}/${popModel.value.trim()}`) : '';
    const ok = await todoToTask(p.id, p.repo, agent);
    if (ok) addDialogs.popover.value = null;
  };
  return (
    <div class="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) addDialogs.popover.value = null; }}>
      <section class="panel dlg sm" id="pop" role="dialog" aria-label={t('todo.popTitle')}>
        <header><b>{t('todo.popTitle')}</b><button class="btn icon sm" type="button" aria-label={t('close')} onClick={() => { addDialogs.popover.value = null; }}><Gl n="close" /></button></header>
        <div class="bd">
          <p class="hint">{item?.text}</p>
          <label>{t('todo.popProject')}
            <select class="field" id="pop-repo" value={p.repo} onChange={(e) => { addDialogs.popover.value = { id: p.id, repo: (e.target as HTMLSelectElement).value }; }}>
              {projects.map((x) => <option value={x.name}>{x.name}</option>)}
            </select>
          </label>
          <label>{t('todo.popProgram')}</label>
          <div class="prog">
            {['claude', 'codex', 'pi', 'omp'].map((x) => (
              <button type="button" class={`btn sm ${popProgram.value === x ? 'on' : ''}`} key={x} data-prog={x} onClick={() => { popProgram.value = x; popModel.value = ''; }}>{x}</button>
            ))}
          </div>
          <label>{t('todo.popModel')}
            <input class="field" id="pop-model" list="models-list" value={popModel.value} placeholder={list.loading ? t('todo.modelsLoading') : t('todo.modelPh')} onInput={(e) => { popModel.value = (e.target as HTMLInputElement).value; }} />
            <datalist id="models-list">{list.names.map((n) => <option value={n} />)}</datalist>
          </label>
          <div class="hint">{list.loading ? t('todo.modelsLoading') : list.names.length ? t('todo.modelsCount', { n: list.names.length }) : t('todo.modelsFree')}</div>
          <div class="act">
            <button class="btn primary" type="button" id="pop-go" onClick={() => void go()}>{t('todo.popGo')}</button>
            <button class="btn" type="button" onClick={() => { addDialogs.popover.value = null; }}>{t('cancel')}</button>
          </div>
        </div>
      </section>
    </div>
  );
}

export function Dialogs(): JSX.Element {
  return (
    <>
      <AddGalaxy />
      <TodoPopover />
      <AddUniverse />
      <FirstRun />
      <Coach />
    </>
  );
}

void galaxyId;
