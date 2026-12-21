import React from 'react';
import { useTranslation } from 'react-i18next';
import { PatientSummary, searchPatients } from '../lib/api';
import SearchPickerModal from './search-picker-modal.component';
import { RAW_TEXT } from '../constants';

interface Props {
  open: boolean;
  patientLabel: string;
  records: number;
  onConfirm: (patient: PatientSummary) => void;
  onCancel: () => void;
}

/**
 * Finds the patient on the server: choosing one moves the records of the file to them, and the
 * patient of the file is not created (it would be a duplicate).
 */
export default function IdentifyModal({ open, patientLabel, records, onConfirm, onCancel }: Props) {
  const { t } = useTranslation();
  return (
    <SearchPickerModal<PatientSummary>
      open={open}
      heading={t('dataImportIdentifyTitle', 'Identify the patient')}
      help={t(
        'dataImportIdentifyHelp',
        'Search the server for {{patient}}. The {{count}} records of the file will be moved to the patient you choose, and the patient of the file will not be created.',
        { ...RAW_TEXT, patient: patientLabel, count: records },
      )}
      placeholder={t('dataImportIdentifySearch', 'Name or identifier')}
      confirmText={t('dataImportIdentifyConfirm', 'Identify')}
      search={searchPatients}
      idOf={(p) => p.id}
      labelOf={(p) => [p.name, p.gender, p.birthDate, p.identifiers.join(', ')].filter(Boolean).join(' · ')}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
