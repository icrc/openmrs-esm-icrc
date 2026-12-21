import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { browserLedger, createUploadApi } from '../lib/api';
import { addHistory, HistoryEntry, readHistory } from '../lib/history';
import { Identity } from '../lib/prepare';
import { BatchStore } from '../lib/store';
import { runUpload } from '../lib/upload';

interface Options {
  store: BatchStore;
  identity: Identity;
  concurrency: number;
  userName?: string;
}

/** Sends records to the server, and keeps a note of each upload. */
export function useUpload({ store, identity, concurrency, userName }: Options) {
  const api = useMemo(() => createUploadApi(), []);
  const [running, setRunning] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[]>(() => readHistory());
  const abort = useRef<AbortController | null>(null);

  useEffect(() => () => abort.current?.abort(), []);

  const upload = useCallback(
    async (keys: string[]) => {
      if (!store.batch || running) return;
      const controller = new AbortController();
      abort.current = controller;
      setRunning(true);
      const before = store.counts().done;
      try {
        await runUpload({
          batch: store.batch,
          keys,
          status: store.status,
          setStatus: store.setStatus,
          replace: (key, resource) => store.replace(key, resource),
          api,
          identity,
          ledger: browserLedger(),
          ids: store.ids,
          concurrency,
          signal: controller.signal,
        });
      } finally {
        abort.current = null;
        setRunning(false);
        const counts = store.counts();
        const sent = counts.done - before;
        if (sent > 0 || counts.failed > 0) {
          setHistory(
            addHistory({
              at: new Date().toISOString(),
              user: userName,
              file: store.fileName,
              exportedBy: store.batch?.source.user,
              location: store.batch?.source.location,
              sent,
              failed: counts.failed + counts.blocked,
            }),
          );
        }
      }
    },
    [api, concurrency, identity, running, store, userName],
  );

  const stop = useCallback(() => abort.current?.abort(), []);

  return { running, upload, stop, history };
}
