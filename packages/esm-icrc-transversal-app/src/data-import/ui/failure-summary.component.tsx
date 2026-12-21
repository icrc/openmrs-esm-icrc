import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@carbon/react';
import { ErrorFilled } from '@carbon/react/icons';
import styles from './data-import.scss';
import { useFailureText } from './use-words';
import { failureGroups } from '../lib/report';
import { BatchStore, useAnyChange } from '../lib/store';

interface Props {
  store: BatchStore;
  running: boolean;
  onRetry: (keys: string[]) => void;
}

export default function FailureSummary({ store, running, onRetry }: Props) {
  const { t } = useTranslation();
  const failureText = useFailureText();
  useAnyChange(store);
  const items = [...(store.batch?.items.values() ?? [])];
  const groups = failureGroups(items, store.status);
  if (groups.length === 0) return null;
  const failedKeys = items.filter((i) => ['failed', 'blocked'].includes(store.status(i.key).state)).map((i) => i.key);
  return (
    <div className={styles.failures} role="alert">
      <div className={styles.failuresTitle}>
        <ErrorFilled />
        <strong>
          {t('dataImportFailures', '{{count}} records failed', {
            count: groups.reduce((n, g) => n + g.keys.length, 0),
          })}
        </strong>
      </div>
      <ul className={styles.failuresList}>
        {groups.slice(0, 8).map((group) => (
          <li key={group.message}>
            <strong>{group.keys.length}×</strong> {failureText(group)}
          </li>
        ))}
        {groups.length > 8 && (
          <li>{t('dataImportMoreReasons', '…and {{count}} other reasons', { count: groups.length - 8 })}</li>
        )}
      </ul>
      <Button size="sm" kind="tertiary" disabled={running} onClick={() => onRetry(failedKeys)}>
        {t('dataImportRetryFailed', 'Retry failed')}
      </Button>
    </div>
  );
}
