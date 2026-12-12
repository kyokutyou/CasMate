import type { Response } from 'express';
import type { ApplicationSettings } from '../../shared/types';
import { defaultClockDesign, defaultClockOptions } from '../../shared/obs-clock';
import type { AppState } from '../core/app-state';

export function sendObsClockEvents(state: AppState, response: Response, closing?: AbortSignal): void {
  response.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
  let lastMessage: string | undefined;
  let closed = false;
  const send = (clock: ApplicationSettings['obsClock']) => {
    if (closed || response.destroyed || response.writableEnded) return;
    const message = JSON.stringify({ options: clock?.options ?? defaultClockOptions, design: clock?.design ?? defaultClockDesign });
    if (lastMessage === message) return;
    lastMessage = message;
    if (!response.write(`data: ${message}\n\n`)) response.destroy();
  };
  const cleanup = () => {
    if (closed) return;
    closed = true;
    unsubscribe();
    closing?.removeEventListener('abort', finish);
    response.off('close', cleanup);
  };
  const finish = () => {
    if (closed) return;
    cleanup();
    if (!response.writableEnded && !response.destroyed) response.end();
  };
  const unsubscribe = state.subscribe(event => {
    if (event.type === 'application.stopping') { finish(); return; }
    if (event.type !== 'settings.changed') return;
    const update = event.payload as { section: string; value: ApplicationSettings };
    if (update.section === 'application') send(update.value.obsClock);
  });
  if (closing?.aborted) { finish(); return; }
  closing?.addEventListener('abort', finish, { once: true });
  response.once('close', cleanup);
  send(state.snapshot().settings.application.obsClock);
}
