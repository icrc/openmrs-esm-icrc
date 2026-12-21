import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, PasswordInput } from '@carbon/react';
import { PIN_LENGTH } from '../lib/transfer-file';
import { RAW_TEXT } from '../constants';

interface Props {
  fileName: string;
  open: boolean;
  busy: boolean;
  error?: string;
  onSubmit: (pin: string) => void;
  onCancel: () => void;
  /** Other words for other uses of the same question (confirming a change). */
  heading?: string;
  help?: string;
  confirmText?: string;
}

export default function PinModal({
  fileName,
  open,
  busy,
  error,
  onSubmit,
  onCancel,
  heading,
  help,
  confirmText,
}: Props) {
  const { t } = useTranslation();
  const [pin, setPin] = useState('');
  useEffect(() => {
    if (open) setPin('');
  }, [open, fileName]);
  const valid = new RegExp(`^\\d{${PIN_LENGTH}}$`).test(pin);
  return (
    <Modal
      open={open}
      size="sm"
      modalHeading={heading ?? t('dataImportEnterPin', 'Enter the PIN of the file')}
      primaryButtonText={busy ? t('dataImportOpening', 'Opening…') : (confirmText ?? t('dataImportOpen', 'Open'))}
      secondaryButtonText={t('dataImportCancel', 'Cancel')}
      primaryButtonDisabled={!valid || busy}
      onRequestClose={onCancel}
      onRequestSubmit={() => valid && onSubmit(pin)}
    >
      <p style={{ marginBottom: '1rem' }}>
        {help ??
          t('dataImportPinHelp', 'The {{PIN_LENGTH}}-digit PIN chosen when {{fileName}} was exported.', {
            ...RAW_TEXT,
            PIN_LENGTH,
            fileName,
          })}
      </p>
      <PasswordInput
        id="data-import-pin"
        labelText={t('dataImportPin', 'PIN')}
        inputMode="numeric"
        autoComplete="off"
        maxLength={PIN_LENGTH}
        value={pin}
        invalid={!!error}
        invalidText={error}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPin(e.target.value.replace(/\D/g, ''))}
        onKeyDown={(e: React.KeyboardEvent) => {
          if (e.key === 'Enter' && valid && !busy) onSubmit(pin);
        }}
      />
    </Modal>
  );
}
