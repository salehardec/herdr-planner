/* The agent's result on the whole page, over the Galaxy: the full note in a wide column, with the answers of
   the task in reach. Esc (see keys.ts through dialogs.ts) or «Свернуть» closes it. */
import type { JSX } from 'preact';
import { useEffect } from 'preact/hooks';
import { addDialogs } from '../dialogs';
import { taskOf } from '../store';
import { closing, loadClosing } from '../closing';
import { t } from '../i18n';
import { Badge, Gl } from './Gl';
import { Translatable } from './Translatable';
import { TaskActionButtons, TellBox } from './AgentActions';
import { RequestActions } from './Request';
import './summary.css';

const attention = (status: string): boolean => ['waiting', 'failed', 'ready', 'plan'].includes(status);

export function AgentSummary(): JSX.Element | null {
  const ref = addDialogs.summary.value;
  const task = ref ? taskOf(ref.task, ref.galaxy) : undefined;
  useEffect(() => {
    if (task) void loadClosing(task);
  }, [task?.id, task?.status, task?.msg]);
  if (!ref) return null;
  const close = (): void => { addDialogs.summary.value = null; };
  const cl = task ? closing.value[task.id] : undefined;
  return (
    <div class="scrim summary-scrim" id="summary" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <section class="panel summary" role="dialog" aria-modal="true" aria-label={t('focus.closing')}>
        <header>
          <span class="sh-title">
            <Gl n="expand" />
            <b>{t('focus.closing')}</b>
            {task && <span class="tagk">{task.tag}</span>}
            {task && <Badge status={task.status} label={task.label || t(`status.${task.status}`)} />}
          </span>
          <span class="sh-buttons">
            <button class="btn" type="button" data-act="summary-close" onClick={close}><Gl n="shrink" />{t('focus.collapse')}</button>
            <button class="btn icon sm" type="button" data-act="summary-close" aria-label={t('focus.collapse')} onClick={close}><Gl n="close" /></button>
          </span>
        </header>
        <div class="summary-scroll">
          <div class="summary-col">
            {!task ? <p class="hint">{t('focus.gone')}</p> : (
              <>
                <h2>{task.title}</h2>
                {cl?.text ? <Translatable text={cl.text} md bar="top" /> : (
                  <p class="hint">{task.status === 'done' ? t('focus.closingNone') : t('focus.closingLoading')}</p>
                )}
                {cl?.truncated && <p class="hint">{t('focus.closingCut')}</p>}
              </>
            )}
          </div>
        </div>
        {task && (
          <div class="summary-foot">
            {attention(task.status)
              ? <RequestActions task={task} input="summary-tell" galaxy={ref.galaxy} />
              : <div class="row"><TaskActionButtons task={task} galaxy={ref.galaxy} /></div>}
            <TellBox task={task} galaxy={ref.galaxy} input="summary-tell" />
          </div>
        )}
      </section>
    </div>
  );
}
