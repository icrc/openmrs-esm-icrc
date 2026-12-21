import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Checkbox, InlineNotification, Modal, TextArea } from '@carbon/react';
import { validateEdit } from '../lib/batch';
import { BatchStore, useItemEdited, useItemStatus } from '../lib/store';
import PinModal from './pin-modal.component';
import { RAW_TEXT } from '../constants';

interface Props {
  store: BatchStore;
  itemKey: string | null;
  onClose: () => void;
  /** Whether the PIN is the one of the file. Saving a change asks for it. */
  verifyPin: (pin: string) => Promise<boolean>;
}

type Mode = 'view' | 'warn' | 'edit' | 'pin';

const MONO: React.CSSProperties = {
  fontFamily: "'IBM Plex Mono', Menlo, Consolas, monospace",
  fontSize: '0.8125rem',
  lineHeight: 1.5,
};

/**
 * The record as JSON. It can be read; to change it the user first reads what can go wrong and says
 * they understand, then edits. A change only lives in this page (the file is not touched).
 */
export default function ResourceModal({ store, itemKey, onClose, verifyPin }: Props) {
  const { t } = useTranslation();
  const open = !!itemKey;
  const key = itemKey ?? '';
  const item = itemKey ? store.batch?.items.get(itemKey) : undefined;
  const status = useItemStatus(store, key);
  const edited = useItemEdited(store, key);
  const [mode, setMode] = useState<Mode>('view');
  const [understood, setUnderstood] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState<string>();
  const [pinError, setPinError] = useState<string>();
  const [checking, setChecking] = useState(false);
  const [pending, setPending] = useState<ReturnType<typeof validateEdit>['resource']>();

  useEffect(() => {
    setMode('view');
    setUnderstood(false);
    setError(undefined);
  }, [itemKey]);

  if (!open || !item) return null;

  const json = JSON.stringify(item.resource, null, 2);
  // What is on the server already (or on its way) cannot be changed any more.
  const locked = ['done', 'exists', 'uploading'].includes(status.state);
  const title = `${item.type}/${item.id}`;

  const errors: Record<string, string> = {
    invalidJson: t('dataImportEditErrorJson', 'This is not valid JSON.'),
    notObject: t('dataImportEditErrorObject', 'The record must be a JSON object.'),
    resourceType: t('dataImportEditErrorType', 'The resourceType cannot be changed (it is {{expected}}).', {
      expected: item.resource.resourceType,
    }),
    id: t('dataImportEditErrorId', 'The id cannot be changed (it is {{expected}}).', { expected: item.resource.id }),
  };

  // The text is checked first; the change is only made once the user confirms with the PIN.
  const save = () => {
    const result = validateEdit(item.resource, text);
    if (!result.resource) return setError(errors[result.error as string]);
    setPending(result.resource);
    setPinError(undefined);
    setMode('pin');
  };

  const confirmWithPin = async (pin: string) => {
    setChecking(true);
    try {
      if (!(await verifyPin(pin))) return setPinError(t('dataImportWrongPin', 'The PIN does not open this file.'));
      if (pending) store.updateResource(item.key, pending);
      setPending(undefined);
      setMode('view');
      setError(undefined);
    } catch {
      setPinError(t('dataImportDamagedFile', 'The file is damaged or is not a data export.'));
    } finally {
      setChecking(false);
    }
  };

  if (mode === 'pin') {
    return (
      <PinModal
        open
        fileName={store.fileName}
        busy={checking}
        error={pinError}
        heading={t('dataImportConfirmWithPin', 'Confirm with the PIN')}
        help={t('dataImportConfirmWithPinHelp', 'Enter the PIN of {{fileName}} to save your changes to {{record}}.', {
          ...RAW_TEXT,
          fileName: store.fileName,
          record: title,
        })}
        confirmText={t('dataImportSaveChanges', 'Save changes')}
        onSubmit={confirmWithPin}
        onCancel={() => {
          setPending(undefined);
          setMode('edit');
        }}
      />
    );
  }

  if (mode === 'warn') {
    return (
      <Modal
        open
        danger
        size="md"
        modalHeading={t('dataImportEditWarningTitle', 'Before you edit this record')}
        primaryButtonText={t('dataImportEditContinue', 'Continue to edit')}
        secondaryButtonText={t('dataImportBack', 'Back')}
        primaryButtonDisabled={!understood}
        onRequestClose={() => setMode('view')}
        onRequestSubmit={() => {
          setText(json);
          setError(undefined);
          setMode('edit');
        }}
      >
        <InlineNotification
          kind="warning"
          lowContrast
          hideCloseButton
          title={t('dataImportEditWarningHeadline', 'Editing clinical data by hand is risky.')}
        />
        <ul style={{ margin: '1rem 0 1rem 1.25rem', listStyle: 'disc' }}>
          <li>
            {t(
              'dataImportEditWarning1',
              'The record is sent to the server exactly as written here. A wrong value, date, code or reference can be saved in the patient’s record, or the server can refuse it.',
            )}
          </li>
          <li>
            {t(
              'dataImportEditWarning2',
              'Changing a reference (patient, encounter, visit) can attach the record to the wrong person or the wrong encounter.',
            )}
          </li>
          <li>
            {t(
              'dataImportEditWarning3',
              'The change is not saved in the file and is lost if you close the file or reload the page. Only this record changes, not the ones that refer to it.',
            )}
          </li>
          <li>{t('dataImportEditWarning5', 'To save a change you will be asked for the PIN of the file.')}</li>
          <li>
            {t(
              'dataImportEditWarning4',
              'Once the record is uploaded it cannot be edited here, and the server keeps the data as it was sent.',
            )}
          </li>
        </ul>
        <Checkbox
          id="data-import-understand"
          labelText={t('dataImportEditUnderstand', 'I understand the risks')}
          checked={understood}
          onChange={(_: unknown, { checked }: { checked: boolean }) => setUnderstood(checked)}
        />
      </Modal>
    );
  }

  if (mode === 'edit') {
    return (
      <Modal
        open
        danger
        size="lg"
        modalHeading={t('dataImportEditing', 'Editing {{record}}', { ...RAW_TEXT, record: title })}
        primaryButtonText={t('dataImportSaveChanges', 'Save changes')}
        secondaryButtonText={t('dataImportCancel', 'Cancel')}
        onRequestClose={() => setMode('view')}
        onRequestSubmit={save}
      >
        <TextArea
          id="data-import-json"
          labelText={t('dataImportJson', 'JSON')}
          hideLabel
          rows={22}
          value={text}
          invalid={!!error}
          invalidText={error}
          spellCheck={false}
          style={MONO}
          onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => {
            setText(e.target.value);
            setError(undefined);
          }}
        />
      </Modal>
    );
  }

  return (
    <Modal
      open
      size="lg"
      modalHeading={title}
      primaryButtonText={t('dataImportEditJson', 'Edit')}
      primaryButtonDisabled={locked}
      secondaryButtons={
        edited
          ? [
              { buttonText: t('dataImportClose', 'Close'), onClick: onClose },
              {
                buttonText: t('dataImportRestoreOriginal', 'Restore original'),
                onClick: () => store.restoreOriginal(item.key),
              },
            ]
          : undefined
      }
      secondaryButtonText={t('dataImportClose', 'Close')}
      onRequestClose={onClose}
      onRequestSubmit={() => {
        setUnderstood(false);
        setMode('warn');
      }}
    >
      {edited && (
        <InlineNotification
          kind="info"
          lowContrast
          hideCloseButton
          title={t('dataImportEditedNotice', 'This record was edited here: it differs from the file.')}
        />
      )}
      {locked && (
        <InlineNotification
          kind="info"
          lowContrast
          hideCloseButton
          title={t(
            'dataImportCannotEdit',
            'This record is already on the server (or being uploaded), so it can no longer be edited.',
          )}
        />
      )}
      <pre
        data-testid="resource-json"
        // a long record scrolls: the keyboard has to be able to reach it
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        style={{
          ...MONO,
          maxHeight: '60vh',
          overflow: 'auto',
          background: 'var(--cds-layer-01, #f4f4f4)',
          padding: '1rem',
        }}
      >
        {json}
      </pre>
    </Modal>
  );
}
