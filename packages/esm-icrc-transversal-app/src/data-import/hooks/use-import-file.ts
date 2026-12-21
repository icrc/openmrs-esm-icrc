import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RAW_TEXT } from '../constants';
import { parseBundle } from '../lib/batch';
import { SavedSession, SessionStorage } from '../lib/persistence';
import { BatchStore } from '../lib/store';
import {
  InvalidTransferFileError,
  looksLikeTransferFile,
  openTransferFile,
  pinOpens,
  UnsupportedBrowserError,
  WrongPinError,
} from '../lib/transfer-file';

interface Options {
  store: BatchStore;
  storage: SessionStorage;
  allowed: boolean;
  rememberFile: boolean;
  maxFileSizeMb: number;
  onLoaded: () => void;
}

interface Chosen {
  name: string;
  bytes: Uint8Array;
}

/**
 * Choosing a file, asking for its PIN, opening it, and picking up a file kept by an earlier visit.
 * What the user does to the batch is saved with the sealed file, so a reload does it again.
 */
export function useImportFile({ store, storage, allowed, rememberFile, maxFileSizeMb, onLoaded }: Options) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState<Chosen | null>(null);
  const [opening, setOpening] = useState(false);
  const [pinError, setPinError] = useState<string>();
  const [fileError, setFileError] = useState<string>();
  const [resumable, setResumable] = useState<SavedSession | null>(null);
  const kept = useRef<Chosen | null>(null);
  /** The file as received (sealed): what a PIN is checked against when a change is saved. */
  const sealed = useRef<Uint8Array | null>(null);
  const toRestore = useRef<SavedSession | null>(null);

  useEffect(() => {
    if (rememberFile && allowed) storage.load().then(setResumable);
  }, [rememberFile, allowed, storage]);

  const removedCount = store.removedKeys.length;
  const identifiedCount = store.identifications.length;
  useEffect(() => {
    if (!kept.current || !store.batch) return;
    const timer = setTimeout(() => {
      if (!kept.current) return;
      storage.save({
        ...kept.current,
        savedAt: new Date().toISOString(),
        removed: [...store.removedKeys],
        identified: [...store.identifications],
      });
    }, 500);
    return () => clearTimeout(timer);
  }, [removedCount, identifiedCount, storage, store]);

  const recordCount = store.batch?.items.size;
  useEffect(() => {
    if (store.batch && recordCount === 0) {
      kept.current = null;
      storage.clear();
    }
  }, [recordCount, storage, store]);

  const onFile = useCallback(
    async (_event: unknown, { addedFiles }: { addedFiles: File[] }) => {
      const file = addedFiles?.[0];
      if (!file) return;
      setFileError(undefined);
      if (file.size > maxFileSizeMb * 1024 * 1024) {
        return setFileError(
          t('dataImportFileTooLarge', 'The file is larger than {{maxFileSizeMb}} MB.', { maxFileSizeMb }),
        );
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!looksLikeTransferFile(bytes)) {
        return setFileError(
          t('dataImportNotAnExport', '{{name}} is not a data export of the OpenMRS Android app.', {
            ...RAW_TEXT,
            name: file.name,
          }),
        );
      }
      setPinError(undefined);
      toRestore.current = null;
      setSelected({ name: file.name, bytes });
    },
    [maxFileSizeMb, t],
  );

  const resume = useCallback(() => {
    if (!resumable) return;
    toRestore.current = resumable;
    setPinError(undefined);
    setSelected({ name: resumable.name, bytes: resumable.bytes });
    setResumable(null);
  }, [resumable]);

  const discardResumable = useCallback(() => {
    storage.clear();
    setResumable(null);
  }, [storage]);

  const onPin = useCallback(
    async (pin: string) => {
      if (!selected) return;
      setOpening(true);
      try {
        const batch = parseBundle(await openTransferFile(selected.bytes, pin));
        store.load(batch, selected.name);
        kept.current = rememberFile ? selected : null;
        sealed.current = selected.bytes;
        if (toRestore.current) {
          store.restore(toRestore.current);
          toRestore.current = null;
        } else if (rememberFile) {
          storage.save({ ...selected, savedAt: new Date().toISOString(), removed: [], identified: [] });
        }
        setSelected(null);
        onLoaded();
      } catch (e) {
        if (e instanceof WrongPinError) {
          setPinError(t('dataImportWrongPin', 'The PIN does not open this file.'));
        } else if (e instanceof UnsupportedBrowserError) {
          setSelected(null);
          setFileError(
            t(
              'dataImportUnsupportedBrowser',
              'This browser cannot open export files. Use a current Chrome, Edge or Firefox.',
            ),
          );
        } else {
          setSelected(null);
          setFileError(
            e instanceof InvalidTransferFileError
              ? t('dataImportDamagedFile', 'The file is damaged or is not a data export.')
              : String(e),
          );
        }
      } finally {
        setOpening(false);
      }
    },
    [selected, store, storage, rememberFile, onLoaded, t],
  );

  const cancelPin = useCallback(() => {
    setSelected(null);
    toRestore.current = null;
  }, []);

  const closeFile = useCallback(() => {
    kept.current = null;
    sealed.current = null;
    toRestore.current = null;
    storage.clear();
    store.clear();
  }, [storage, store]);

  const verifyPin = useCallback(async (pin: string) => (sealed.current ? pinOpens(sealed.current, pin) : false), []);

  return {
    selected,
    opening,
    pinError,
    fileError,
    dismissError: () => setFileError(undefined),
    resumable,
    onFile,
    onPin,
    cancelPin,
    resume,
    discardResumable,
    closeFile,
    verifyPin,
  };
}
