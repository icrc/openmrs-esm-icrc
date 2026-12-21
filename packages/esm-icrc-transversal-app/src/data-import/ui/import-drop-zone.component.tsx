import React from 'react';
import { useTranslation } from 'react-i18next';
import { ActionableNotification, Button, FileUploaderDropContainer } from '@carbon/react';
import { RAW_TEXT } from '../constants';
import { SavedSession } from '../lib/persistence';
import styles from './data-import.scss';

interface Props {
  /** A file kept by an earlier visit, still sealed with its PIN. */
  resumable: SavedSession | null;
  onResume: () => void;
  onDiscard: () => void;
  onFile: (event: unknown, files: { addedFiles: File[] }) => void;
}

export default function ImportDropZone({ resumable, onResume, onDiscard, onFile }: Props) {
  const { t } = useTranslation();
  return (
    <>
      {resumable && (
        <ActionableNotification
          kind="info"
          lowContrast
          hideCloseButton
          inline
          title={t('dataImportResumeTitle', 'Continue with {{name}}?', { ...RAW_TEXT, name: resumable.name })}
          subtitle={t(
            'dataImportResumeBody',
            'The file was kept in this browser, sealed with its PIN. Enter the PIN to pick up where you left off.',
          )}
          actionButtonLabel={t('dataImportResume', 'Continue')}
          onActionButtonClick={onResume}
        >
          <Button kind="ghost" size="sm" onClick={onDiscard}>
            {t('dataImportDiscard', 'Discard')}
          </Button>
        </ActionableNotification>
      )}
      <div className={styles.dropzone}>
        <FileUploaderDropContainer
          labelText={t('dataImportDropFile', 'Drag the export file here or click to select it (.omrs)')}
          multiple={false}
          onAddFiles={onFile}
        />
      </div>
    </>
  );
}
