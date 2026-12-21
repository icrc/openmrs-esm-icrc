import React, { memo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Checkbox, IconButton } from '@carbon/react';
import { ChevronDown, ChevronRight, TrashCan, Upload, UserFollow } from '@carbon/react/icons';
import { PatientGroup } from '../lib/batch';
import { BatchStore, useAnyChange } from '../lib/store';
import TreeNodeRow from './tree-node.component';
import { useDescribe } from './use-words';
import styles from './data-import.scss';

interface Props {
  store: BatchStore;
  group: PatientGroup;
  busy: boolean;
  onUpload: (keys: string[]) => void;
  onRemove: (keys: string[]) => void;
  onIdentify: (group: PatientGroup) => void;
  onViewJson: (key: string) => void;
}

function GroupRow({ store, group, busy, onUpload, onRemove, onIdentify, onViewJson }: Props) {
  const { t } = useTranslation();
  const describe = useDescribe();
  const [open, setOpen] = useState(false);
  useAnyChange(store);

  const items = store.batch?.items;
  const patient = group.hasPatient && group.patientKey ? items?.get(group.patientKey) : undefined;
  const title = patient
    ? describe(patient).title
    : group.patientKey && store.identified.has(group.patientKey)
      ? (store.identified.get(group.patientKey) as string)
      : group.patientKey
        ? t('dataImportPatientOnServer', 'Patient {{id}} (already on the server)', {
            id: group.patientKey.split('/')[1],
          })
        : t('dataImportOtherRecords', 'Other records');
  const subtitle = patient ? describe(patient).subtitle : '';
  const done = group.keys.filter((k) => ['done', 'exists'].includes(store.status(k).state)).length;
  const failed = group.keys.filter((k) => ['failed', 'blocked'].includes(store.status(k).state)).length;
  const finished = done === group.keys.length;
  // Only a patient recorded with "Identify later" in the app (a placeholder) can be identified; one
  // that was registered is a real patient and stays as it is.
  const canIdentify = !!patient?.unidentified && !['done', 'exists'].includes(store.status(patient.key).state);

  return (
    <div className={styles.group} data-testid={`group-${group.id}`}>
      <div className={styles.groupHeader}>
        <span className={styles.checkbox}>
          <Checkbox
            id={`select-${group.id}`}
            hideLabel
            labelText={t('dataImportSelect', 'Select')}
            checked={store.selected.has(group.id)}
            disabled={busy}
            onChange={(_: unknown, { checked }: { checked: boolean }) => store.toggleSelected(group.id, checked)}
          />
        </span>
        <IconButton
          kind="ghost"
          size="sm"
          label={open ? t('dataImportCollapse', 'Collapse') : t('dataImportExpand', 'Expand')}
          onClick={() => setOpen(!open)}
        >
          {open ? <ChevronDown /> : <ChevronRight />}
        </IconButton>
        <strong>{title}</strong>
        <span className={styles.subtitle}>{subtitle}</span>
        <span className={styles.grow} />
        <span className={styles.progress}>
          {t('dataImportGroupProgress', '{{done}} of {{total}} uploaded', { done, total: group.keys.length })}
          {failed > 0 && (
            <span className={styles.errorText}>
              {' '}
              · {t('dataImportGroupFailed', '{{count}} failed', { count: failed })}
            </span>
          )}
        </span>
        {canIdentify && (
          <Button kind="ghost" size="sm" renderIcon={UserFollow} disabled={busy} onClick={() => onIdentify(group)}>
            {patient?.unidentified ? t('dataImportIdentifyNow', 'Identify now') : t('dataImportIdentify', 'Identify')}
          </Button>
        )}
        <Button
          kind="tertiary"
          size="sm"
          renderIcon={Upload}
          disabled={busy || finished}
          onClick={() => onUpload(group.keys)}
        >
          {t('dataImportUpload', 'Upload')}
        </Button>
        <IconButton
          kind="ghost"
          size="sm"
          label={t('dataImportRemoveGroup', 'Remove from the upload')}
          disabled={busy}
          onClick={() => onRemove(group.keys)}
        >
          <TrashCan />
        </IconButton>
      </div>
      {open && (
        <div>
          {group.roots.map((node) => (
            <TreeNodeRow
              key={node.key}
              store={store}
              node={node}
              depth={0}
              busy={busy}
              onRemove={(key) => onRemove([key])}
              onViewJson={onViewJson}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export default memo(GroupRow);
