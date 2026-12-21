import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@carbon/react';
import { RAW_TEXT } from '../constants';
import styles from './data-import.scss';

interface Props {
  /** The provider the encounters of colleagues are saved under. */
  providerName: string;
  /** Whether the user chose it (otherwise it is their own). */
  chosen: boolean;
  running: boolean;
  onChoose: () => void;
  onUseOwn: () => void;
}

export default function ProviderLine({ providerName, chosen, running, onChoose, onUseOwn }: Props) {
  const { t } = useTranslation();
  return (
    <div className={styles.providerLine}>
      <div className={styles.providerText}>
        <strong>{t('dataImportProviderLineTitle', 'Provider on your colleagues’ encounters')}</strong>
        <span>
          {t(
            'dataImportProviderLine',
            'When the provider of an encounter is not visible to this account, the encounter is saved under {{provider}}. Providers this account can see are kept as recorded.',
            { ...RAW_TEXT, provider: providerName },
          )}
        </span>
      </div>
      <div className={styles.providerActions}>
        <Button kind="tertiary" size="sm" disabled={running} onClick={onChoose}>
          {t('dataImportChooseProvider', 'Choose another provider')}
        </Button>
        {chosen && (
          <Button kind="ghost" size="sm" disabled={running} onClick={onUseOwn}>
            {t('dataImportUseOwnProvider', 'Use my own provider')}
          </Button>
        )}
      </div>
    </div>
  );
}
