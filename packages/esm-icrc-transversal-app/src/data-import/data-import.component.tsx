import React, { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { InlineNotification, ProgressBar } from '@carbon/react';
import { useConfig, useSession, userHasAccess } from '@openmrs/esm-framework';
import { CardHeader } from '@openmrs/esm-patient-common-lib';
import { useBatchView } from './hooks/use-batch-view';
import { useImportFile } from './hooks/use-import-file';
import { useUpload } from './hooks/use-upload';
import { PatientGroup } from './lib/batch';
import { indexedDbStorage } from './lib/persistence';
import { BatchStore, useAnyChange, useStructure } from './lib/store';
import BatchList from './ui/batch-list.component';
import BatchSummary from './ui/batch-summary.component';
import CheckPanel from './ui/check-panel.component';
import ConfirmRemoveModal, { RemoveRequest } from './ui/confirm-remove-modal.component';
import FailureSummary from './ui/failure-summary.component';
import HistoryPanel from './ui/history-panel.component';
import IdentifyModal from './ui/identify-modal.component';
import ImportDropZone from './ui/import-drop-zone.component';
import LocationNotice from './ui/location-notice.component';
import PinModal from './ui/pin-modal.component';
import ProviderLine from './ui/provider-line.component';
import ProviderModal from './ui/provider-modal.component';
import ResourceModal from './ui/resource-modal.component';
import { useDescribe } from './ui/use-words';
import styles from './ui/data-import.scss';

interface DataImportConfig {
  dataImport?: {
    uploadConcurrency?: number;
    maxFileSizeMb?: number;
    requiredPrivilege?: string;
    rememberFile?: boolean;
  };
}

export default function DataImport() {
  const { t } = useTranslation();
  const describe = useDescribe();
  const { dataImport } = useConfig<DataImportConfig>();
  const requiredPrivilege = dataImport?.requiredPrivilege ?? '';
  const session = useSession();
  const store = useMemo(() => new BatchStore(), []);
  const storage = useMemo(() => indexedDbStorage(), []);
  useStructure(store);
  useAnyChange(store);

  const allowed = !requiredPrivilege || (!!session?.user && userHasAccess(requiredPrivilege, session.user));

  const [provider, setProvider] = useState<{ uuid: string; display: string } | null>(null);
  const [removing, setRemoving] = useState<RemoveRequest | null>(null);
  const [identifying, setIdentifying] = useState<PatientGroup | null>(null);
  const [choosingProvider, setChoosingProvider] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);

  const identity = useMemo(
    () => ({
      providerUuid: provider?.uuid ?? session?.currentProvider?.uuid,
      providerName: provider?.display ?? session?.user?.person?.display ?? session?.user?.display,
      userUuid: session?.user?.uuid,
      location: session?.sessionLocation?.uuid
        ? { uuid: session.sessionLocation.uuid, name: session.sessionLocation.display }
        : undefined,
    }),
    [provider, session],
  );

  const view = useBatchView(store);
  const file = useImportFile({
    store,
    storage,
    allowed,
    rememberFile: dataImport?.rememberFile ?? true,
    maxFileSizeMb: dataImport?.maxFileSizeMb ?? 64,
    onLoaded: view.reset,
  });
  const { running, upload, stop, history } = useUpload({
    store,
    identity,
    concurrency: dataImport?.uploadConcurrency ?? 4,
    userName: session?.user?.person?.display ?? session?.user?.display,
  });

  const askRemove = useCallback((keys: string[]) => setRemoving({ keys, records: store.cascadeSize(keys) }), [store]);

  const closeFile = () => {
    file.closeFile();
    setProvider(null);
    view.reset();
  };

  const identifyingPatient = identifying?.patientKey ? store.batch?.items.get(identifying.patientKey) : undefined;
  const counts = store.counts();
  const title = t('dataImportTitle', 'Import data from the Android app');

  if (!allowed) {
    return (
      <div className={styles.widget}>
        <CardHeader title={title} children={undefined} />
        <div className={styles.container}>
          <InlineNotification
            kind="warning"
            lowContrast
            hideCloseButton
            title={t('dataImportNoAccess', 'You do not have access to the data import.')}
          />
        </div>
      </div>
    );
  }

  return (
    <div className={styles.widget}>
      <CardHeader title={title} children={undefined} />
      <div className={styles.container}>
        <p>
          {t(
            'dataImportDescription',
            'Open a file exported by the OpenMRS Android app, check what it contains and upload it to this server.',
          )}
        </p>
        {file.fileError && (
          <InlineNotification
            kind="error"
            lowContrast
            title={t('dataImportCannotOpenFile', 'Cannot open the file')}
            subtitle={file.fileError}
            onCloseButtonClick={file.dismissError}
          />
        )}

        {!store.batch ? (
          <ImportDropZone
            resumable={file.resumable}
            onResume={file.resume}
            onDiscard={file.discardResumable}
            onFile={file.onFile}
          />
        ) : (
          <>
            <BatchSummary
              store={store}
              running={running}
              onUpload={upload}
              onStop={stop}
              onAskRemove={askRemove}
              onClose={closeFile}
            />
            <LocationNotice
              fileLocation={store.batch.source.location}
              sessionLocation={session?.sessionLocation?.display}
            />
            {identity.providerUuid && (
              <ProviderLine
                providerName={identity.providerName ?? identity.providerUuid}
                chosen={!!provider}
                running={running}
                onChoose={() => setChoosingProvider(true)}
                onUseOwn={() => setProvider(null)}
              />
            )}
            <CheckPanel store={store} identity={identity} disabled={running || counts.total === 0} />
            <FailureSummary store={store} running={running} onRetry={upload} />
            {(running || counts.uploading > 0) && (
              <ProgressBar
                label={t('dataImportUploadingProgress', 'Uploading')}
                value={counts.done + counts.failed + counts.blocked + counts.missing}
                max={Math.max(counts.total, 1)}
              />
            )}
            {counts.total === 0 ? (
              <p>{t('dataImportNothingLeft', 'Nothing left to upload.')}</p>
            ) : (
              <BatchList
                store={store}
                view={view}
                running={running}
                onUpload={upload}
                onRemove={askRemove}
                onIdentify={setIdentifying}
                onViewJson={setViewing}
              />
            )}
          </>
        )}

        <HistoryPanel entries={history} />

        <PinModal
          open={!!file.selected}
          fileName={file.selected?.name ?? ''}
          busy={file.opening}
          error={file.pinError}
          onSubmit={file.onPin}
          onCancel={file.cancelPin}
        />
        <IdentifyModal
          open={!!identifying}
          patientLabel={identifyingPatient ? describe(identifyingPatient).title : ''}
          records={identifying ? identifying.keys.length - 1 : 0}
          onCancel={() => setIdentifying(null)}
          onConfirm={(patient) => {
            if (identifying?.patientKey) store.identify(identifying.patientKey, patient.id, patient.name);
            setIdentifying(null);
          }}
        />
        <ResourceModal store={store} itemKey={viewing} onClose={() => setViewing(null)} verifyPin={file.verifyPin} />
        <ProviderModal
          open={choosingProvider}
          onCancel={() => setChoosingProvider(false)}
          onConfirm={(p) => {
            setProvider({ uuid: p.uuid, display: p.display });
            setChoosingProvider(false);
          }}
        />
        <ConfirmRemoveModal
          request={removing}
          onCancel={() => setRemoving(null)}
          onConfirm={(keys) => {
            store.remove(keys);
            setRemoving(null);
          }}
        />
      </div>
    </div>
  );
}
