import type { JSX } from 'preact';
import { addDialogs } from '../dialogs';

export function AddUniverse(): JSX.Element | null {
  if (!addDialogs.universe.value) return null;
  return null;
}
