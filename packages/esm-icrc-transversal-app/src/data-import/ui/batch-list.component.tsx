import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button, ContentSwitcher, Pagination, Search, Switch } from '@carbon/react';
import { BatchView, Filter, FILTERS } from '../hooks/use-batch-view';
import { PatientGroup } from '../lib/batch';
import { BatchStore } from '../lib/store';
import GroupRow from './group-row.component';
import styles from './data-import.scss';

interface Props {
  store: BatchStore;
  view: BatchView;
  running: boolean;
  onUpload: (keys: string[]) => void;
  onRemove: (keys: string[]) => void;
  onIdentify: (group: PatientGroup) => void;
  onViewJson: (key: string) => void;
}

/** The patients of the file: search, status filter, selection, and one row for each. */
export default function BatchList({ store, view, running, onUpload, onRemove, onIdentify, onViewJson }: Props) {
  const { t } = useTranslation();
  const { filtered } = view;

  const toggleShown = () => {
    const allSelected = filtered.length > 0 && filtered.every((g) => store.selected.has(g.id));
    filtered.forEach((g) => store.toggleSelected(g.id, !allSelected));
  };

  return (
    <>
      <div className={styles.toolbar}>
        <div style={{ flex: 1, minWidth: '14rem' }}>
          <Search
            size="md"
            labelText={t('dataImportSearch', 'Search')}
            placeholder={t('dataImportSearchPlaceholder', 'Search patients by name or identifier')}
            value={view.query}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => view.search(e.target.value)}
          />
        </div>
        <ContentSwitcher
          size="md"
          selectedIndex={FILTERS.indexOf(view.filter)}
          onChange={({ name }: { name: Filter }) => view.filterBy(name)}
        >
          <Switch name="all" text={t('dataImportFilterAll', 'All')} />
          <Switch name="pending" text={t('dataImportFilterPending', 'Waiting')} />
          <Switch name="failed" text={t('dataImportFilterFailed', 'Problems')} />
          <Switch name="uploaded" text={t('dataImportFilterUploaded', 'Uploaded')} />
        </ContentSwitcher>
        <Button kind="ghost" size="md" disabled={running} onClick={toggleShown}>
          {t('dataImportSelectAll', 'Select / clear all shown')}
        </Button>
      </div>
      <div>
        {view.visible.map((group) => (
          <GroupRow
            key={group.id}
            store={store}
            group={group}
            busy={running}
            onUpload={onUpload}
            onRemove={onRemove}
            onIdentify={onIdentify}
            onViewJson={onViewJson}
          />
        ))}
        {filtered.length === 0 && <p>{t('dataImportNoMatches', 'No patient matches.')}</p>}
      </div>
      <Pagination
        page={view.page}
        pageSize={view.pageSize}
        pageSizes={[10, 25, 50, 100]}
        totalItems={filtered.length}
        onChange={({ page, pageSize }: { page: number; pageSize: number }) => view.paginate(page, pageSize)}
      />
    </>
  );
}
