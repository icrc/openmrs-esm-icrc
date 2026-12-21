import React from 'react';
import { useTranslation } from 'react-i18next';
import { Tag } from '@carbon/react';
import { BatchStore, useItemStatus } from '../lib/store';
import { useFailureText } from './use-words';

export function StatusTag({ store, itemKey }: { store: BatchStore; itemKey: string }) {
  const { t } = useTranslation();
  const failureText = useFailureText();
  const status = useItemStatus(store, itemKey);
  switch (status.state) {
    case 'uploading':
      return <Tag type="blue">{t('dataImportUploading', 'Uploading…')}</Tag>;
    case 'done':
      return <Tag type="green">{t('dataImportUploaded', 'Uploaded')}</Tag>;
    case 'exists':
      return <Tag type="green">{t('dataImportAlreadyOnServer', 'Already on the server')}</Tag>;
    case 'failed':
      return (
        <span title={failureText(status)}>
          <Tag type="red">{t('dataImportFailed', 'Failed')}</Tag>
        </span>
      );
    case 'blocked':
      return (
        <span title={t('dataImportBlockedHint', 'Not sent: a record it depends on could not be sent')}>
          <Tag type="magenta">{t('dataImportBlocked', 'Blocked')}</Tag>
        </span>
      );
    case 'missing-original':
      return (
        <span title={t('dataImportMissingOriginalHint', 'An edit of a record the server does not have')}>
          <Tag type="purple">{t('dataImportMissingOriginal', 'Original not on server')}</Tag>
        </span>
      );
    default:
      return <Tag type="gray">{t('dataImportWaiting', 'Waiting')}</Tag>;
  }
}
