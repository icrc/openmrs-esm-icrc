import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, InlineLoading, InlineNotification } from '@carbon/react';
import { createUploadApi, findSimilarPatients } from '../lib/api';
import { findDuplicates } from '../lib/duplicates';
import { Identity } from '../lib/prepare';
import { Issue, runPreflight } from '../lib/preflight';
import { BatchStore } from '../lib/store';
import { RAW_TEXT } from '../constants';

interface Props {
  store: BatchStore;
  identity: Identity;
  disabled: boolean;
}

const api = createUploadApi();

export default function CheckPanel({ store, identity, disabled }: Props) {
  const { t } = useTranslation();
  const [checking, setChecking] = useState(false);
  const [issues, setIssues] = useState<Issue[] | null>(null);
  const [duplicates, setDuplicates] = useState(0);
  const abort = useRef<AbortController | null>(null);

  const text = (issue: Issue) => {
    const params = { ...RAW_TEXT, count: issue.count, detail: issue.detail ?? '' };
    switch (issue.code) {
      case 'unidentified':
        return t(
          'dataImportIssueUnidentified',
          '{{count}} patients recorded with "Identify later" have to be identified first.',
          params,
        );
      case 'locationMissing':
        return t(
          'dataImportIssueLocationMissing',
          '{{count}} locations named in the records are not on the server ({{detail}}).',
          params,
        );
      case 'encounterTypeMissing':
        return t(
          'dataImportIssueEncounterTypeMissing',
          '{{count}} encounters use an encounter type that the server does not have or this account cannot see ({{detail}}).',
          params,
        );
      case 'visitTypeMissing':
        return t(
          'dataImportIssueVisitTypeMissing',
          '{{count}} visits use a visit type that the server does not have or this account cannot see ({{detail}}).',
          params,
        );
      case 'patientMissing':
        return t(
          'dataImportIssuePatientMissing',
          '{{count}} patients that records belong to are not on the server ({{detail}}).',
          params,
        );
      case 'noIdentifierType':
        return t(
          'dataImportIssueNoIdentifierType',
          '{{count}} patients have no identifier and the server has no required identifier type to generate one.',
          params,
        );
      case 'providerReplaced':
        return t(
          'dataImportIssueProviderReplaced',
          '{{count}} encounters are by providers this account cannot see: they will be sent under {{detail}}.',
          params,
        );
      case 'missingOriginal':
        return t(
          'dataImportIssueMissingOriginal',
          '{{count}} edits are of records the server does not have: they cannot be applied.',
          params,
        );
      case 'alreadyOnServer':
        return t(
          'dataImportIssueAlreadyOnServer',
          '{{count}} records are on the server already and will not be sent again.',
          params,
        );
    }
  };

  const check = async () => {
    if (!store.batch) return;
    const controller = new AbortController();
    abort.current = controller;
    setChecking(true);
    setIssues(null);
    store.clearWarnings();
    try {
      setIssues(await runPreflight(store.batch, api, identity));
      const found = await findDuplicates(store.batch, findSimilarPatients, {
        signal: controller.signal,
        onFound: (key, matches) =>
          store.setWarning(
            key,
            matches.map((m) => [m.name, m.gender, m.birthDate, m.identifiers.join(', ')].filter(Boolean).join(' · ')),
          ),
      });
      setDuplicates(found.size);
    } finally {
      abort.current = null;
      setChecking(false);
    }
  };

  return (
    <div>
      <Button kind="tertiary" size="md" disabled={disabled || checking} onClick={check}>
        {t('dataImportCheck', 'Check before upload')}
      </Button>
      {checking && <InlineLoading description={t('dataImportChecking', 'Checking…')} />}
      {issues && !checking && (
        <div style={{ marginTop: '0.5rem' }}>
          {issues.length === 0 && duplicates === 0 && (
            <InlineNotification
              kind="success"
              lowContrast
              hideCloseButton
              title={t('dataImportCheckClean', 'Nothing found that the server would refuse.')}
            />
          )}
          {issues.map((issue) => (
            <InlineNotification
              key={issue.code}
              kind={issue.level === 'error' ? 'error' : issue.level === 'warning' ? 'warning' : 'info'}
              lowContrast
              hideCloseButton
              title={text(issue)}
            />
          ))}
          {duplicates > 0 && (
            <InlineNotification
              kind="warning"
              lowContrast
              hideCloseButton
              title={t(
                'dataImportDuplicates',
                '{{count}} patients look like patients the server already has (same family name, birth date and gender). They are marked in the list.',
                { count: duplicates },
              )}
            />
          )}
        </div>
      )}
    </div>
  );
}

export type { Identity };
