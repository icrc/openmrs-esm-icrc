import React from 'react';
import { useTranslation } from 'react-i18next';
import { Modal } from '@carbon/react';

export interface RemoveRequest {
  keys: string[];
  records: number;
}

interface Props {
  request: RemoveRequest | null;
  onCancel: () => void;
  onConfirm: (keys: string[]) => void;
}

export default function ConfirmRemoveModal({ request, onCancel, onConfirm }: Props) {
  const { t } = useTranslation();
  return (
    <Modal
      open={!!request}
      danger
      size="sm"
      modalHeading={t('dataImportConfirmRemove', 'Remove from the upload?')}
      primaryButtonText={t('dataImportRemove', 'Remove')}
      secondaryButtonText={t('dataImportCancel', 'Cancel')}
      onRequestClose={onCancel}
      onRequestSubmit={() => request && onConfirm(request.keys)}
    >
      <p>
        {t(
          'dataImportConfirmRemoveBody',
          '{{count}} records will be removed, with what depends on them (the encounters of a patient, the observations of an encounter). The file is not changed and nothing is deleted on the server.',
          { count: request?.records ?? 0 },
        )}
      </p>
    </Modal>
  );
}
