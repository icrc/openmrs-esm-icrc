import React from 'react';
import { useTranslation } from 'react-i18next';
import { ProviderSummary, searchProviders } from '../lib/api';
import SearchPickerModal from './search-picker-modal.component';

interface Props {
  open: boolean;
  onConfirm: (provider: ProviderSummary) => void;
  onCancel: () => void;
}

export default function ProviderModal({ open, onConfirm, onCancel }: Props) {
  const { t } = useTranslation();
  return (
    <SearchPickerModal<ProviderSummary>
      open={open}
      heading={t('dataImportProviderTitle', 'Choose a provider')}
      help={t(
        'dataImportProviderHelp',
        'Encounters recorded by a provider this account cannot see are sent under the provider you choose.',
      )}
      placeholder={t('dataImportProviderSearch', 'Provider name or identifier')}
      confirmText={t('dataImportProviderConfirm', 'Use this provider')}
      search={searchProviders}
      idOf={(p) => p.uuid}
      labelOf={(p) => p.display}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
