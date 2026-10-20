/* Modal-ish dialogs the Esc key must be able to close: add a galaxy, add a universe, the todo pop-over. */
import { signal } from '@preact/signals';

export const addDialogs = {
  galaxy: signal(false),
  universe: signal<{ galaxy: string } | null>(null),
  firstRun: signal(false),
  popover: signal<{ id: string; repo: string } | null>(null),
};

export const dialogOpen = (): boolean =>
  addDialogs.galaxy.value || !!addDialogs.universe.value || addDialogs.firstRun.value || !!addDialogs.popover.value;

export function closeDialogs(): void {
  if (addDialogs.popover.value) { addDialogs.popover.value = null; return; }
  if (addDialogs.universe.value) { addDialogs.universe.value = null; return; }
  if (addDialogs.galaxy.value) { addDialogs.galaxy.value = false; return; }
  if (addDialogs.firstRun.value) { addDialogs.firstRun.value = false; }
}
