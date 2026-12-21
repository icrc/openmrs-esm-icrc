import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { RAW_TEXT } from '../constants';
import { BatchItem } from '../lib/batch';
import { ErrorCode, Failure } from '../lib/errors';
import { describe, LabelWords } from '../lib/labels';
import { ReportWords } from '../lib/report';

/** A failure in the user's language; the server's own text is shown as it came. */
export function useFailureText(): (failure: Failure) => string {
  const { t } = useTranslation();
  return useCallback(
    ({ message, code, detail }: Failure) => {
      const text: Record<ErrorCode, string> = {
        identifyFirst: t('dataImportErrorIdentifyFirst', 'Identify this patient before uploading it'),
        noIdentifierType: t(
          'dataImportErrorNoIdentifierType',
          'The patient has no identifier and the server has no required identifier type to generate one',
        ),
        identifierSources: t('dataImportErrorIdentifierSources', 'Could not read the identifier sources: {{detail}}', {
          ...RAW_TEXT,
          detail,
        }),
        identifierGeneration: t('dataImportErrorIdentifierGeneration', 'Could not generate an identifier: {{detail}}', {
          ...RAW_TEXT,
          detail,
        }),
        noIdentifierReturned: t('dataImportErrorNoIdentifierReturned', 'The server returned no identifier'),
        uploadFailed: t('dataImportErrorUploadFailed', 'Upload failed'),
      };
      return code ? text[code] : message;
    },
    [t],
  );
}

export function useDescribe(): (item: BatchItem) => ReturnType<typeof describe> {
  const { t } = useTranslation();
  const words = useMemo<LabelWords>(
    () => ({
      visit: (kind) => t('dataImportKindVisit', '{{kind}} (visit)', { ...RAW_TEXT, kind }),
      encounter: t('dataImportKindEncounter', 'Encounter'),
      observation: t('dataImportKindObservation', 'Observation'),
    }),
    [t],
  );
  return useCallback((item: BatchItem) => describe(item, words), [words]);
}

export function useReportWords(): ReportWords {
  const { t } = useTranslation();
  const failure = useFailureText();
  return useMemo(
    () => ({
      headers: [
        t('dataImportReportType', 'Type'),
        t('dataImportReportId', 'Id'),
        t('dataImportReportMethod', 'Method'),
        t('dataImportReportDescription', 'Description'),
        t('dataImportReportStatus', 'Status'),
        t('dataImportReportMessage', 'Message'),
        t('dataImportReportServerId', 'Server id'),
      ],
      status: {
        pending: t('dataImportWaiting', 'Waiting'),
        uploading: t('dataImportUploadingProgress', 'Uploading'),
        done: t('dataImportUploaded', 'Uploaded'),
        exists: t('dataImportAlreadyOnServer', 'Already on the server'),
        failed: t('dataImportFailed', 'Failed'),
        blocked: t('dataImportBlocked', 'Blocked'),
        'missing-original': t('dataImportMissingOriginal', 'Original not on server'),
      },
      blockedBy: (key: string) => t('dataImportReportBlockedBy', 'Blocked by {{record}}', { ...RAW_TEXT, record: key }),
      failure,
    }),
    [t, failure],
  );
}
