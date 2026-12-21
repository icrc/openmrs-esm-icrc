import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Tag } from '@carbon/react';
import { RAW_TEXT } from '../constants';
import { download, reportRows, toCsv } from '../lib/report';
import { BatchStore, useAnyChange } from '../lib/store';
import { useDescribe, useReportWords } from './use-words';
import styles from './data-import.scss';

interface Props {
  store: BatchStore;
  running: boolean;
  onUpload: (keys: string[]) => void;
  onStop: () => void;
  onAskRemove: (keys: string[]) => void;
  onClose: () => void;
}

/** The file that is open: who exported it, how far the upload is, and what can be done with all of it. */
export default function BatchSummary({ store, running, onUpload, onStop, onAskRemove, onClose }: Props) {
  const { t } = useTranslation();
  const describe = useDescribe();
  const reportWords = useReportWords();
  useAnyChange(store);

  const source = store.batch?.source;
  const counts = store.counts();
  const items = [...(store.batch?.items.values() ?? [])];
  const allKeys = items.map((i) => i.key);
  const selectedKeys = store.selectedKeys();
  const problems = counts.failed + counts.blocked;

  const downloadReport = () =>
    download(
      `import-report-${store.fileName.replace(/\.omrs$/i, '')}.csv`,
      toCsv(reportRows(items, store.status, (i) => describe(i).title, reportWords)),
    );

  return (
    <div className={styles.summary}>
      <div>
        <strong>{store.fileName}</strong>
        <div>
          {source?.user && (
            <Tag size="sm">{t('dataImportExportedBy', 'Exported by {{user}}', { ...RAW_TEXT, user: source.user })}</Tag>
          )}
          {source?.provider && (
            <Tag size="sm">
              {t('dataImportProvider', 'Provider: {{provider}}', { ...RAW_TEXT, provider: source.provider })}
            </Tag>
          )}
          {source?.location && (
            <Tag size="sm">
              {t('dataImportLocation', 'Location: {{location}}', { ...RAW_TEXT, location: source.location })}
            </Tag>
          )}
          {source?.exportedAt && <Tag size="sm">{new Date(source.exportedAt).toLocaleString()}</Tag>}
        </div>
      </div>
      <div className={styles.grow} />
      <div>
        {t('dataImportSummaryCounts', '{{total}} records · {{done}} uploaded · {{failed}} failed', {
          total: counts.total,
          done: counts.done,
          failed: problems,
        })}
        {counts.missing > 0 && (
          <div className={styles.errorText}>
            {t(
              'dataImportMissingOriginalCount',
              '{{count}} edits cannot be applied: the server does not have the original record',
              { count: counts.missing },
            )}
          </div>
        )}
      </div>
      <div className={styles.toolbar}>
        {running ? (
          <Button kind="danger--tertiary" size="md" onClick={onStop}>
            {t('dataImportStop', 'Stop')}
          </Button>
        ) : (
          <>
            <Button
              size="md"
              disabled={counts.total === 0 || counts.done + counts.missing === counts.total}
              onClick={() => onUpload(allKeys)}
            >
              {problems > 0 ? t('dataImportRetry', 'Upload remaining') : t('dataImportUploadAll', 'Upload all')}
            </Button>
            <Button
              kind="secondary"
              size="md"
              disabled={selectedKeys.length === 0}
              onClick={() => onUpload(selectedKeys)}
            >
              {t('dataImportUploadSelected', 'Upload selected ({{count}})', { count: store.selected.size })}
            </Button>
          </>
        )}
        <Button
          kind="tertiary"
          size="md"
          disabled={running || counts.done === 0}
          onClick={() => store.removeFinished()}
        >
          {t('dataImportClearUploaded', 'Clear uploaded')}
        </Button>
        <Button kind="ghost" size="md" onClick={downloadReport}>
          {t('dataImportReport', 'Download report')}
        </Button>
        <Button kind="ghost" size="md" disabled={running} onClick={() => onAskRemove(allKeys)}>
          {t('dataImportDiscardAll', 'Remove all')}
        </Button>
        <Button kind="ghost" size="md" disabled={running} onClick={onClose}>
          {t('dataImportCloseFile', 'Close file')}
        </Button>
      </div>
    </div>
  );
}
