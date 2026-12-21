import React from 'react';
import { useTranslation } from 'react-i18next';
import { Accordion, AccordionItem } from '@carbon/react';
import { HistoryEntry } from '../lib/history';
import { RAW_TEXT } from '../constants';

export default function HistoryPanel({ entries }: { entries: HistoryEntry[] }) {
  const { t } = useTranslation();
  if (entries.length === 0) return null;
  return (
    <Accordion>
      <AccordionItem title={t('dataImportHistory', 'Uploads from this browser ({{count}})', { count: entries.length })}>
        <ul>
          {entries.slice(0, 10).map((e) => (
            <li key={e.at + e.file}>
              {new Date(e.at).toLocaleString()} · {e.file}
              {e.exportedBy
                ? ` · ${t('dataImportExportedBy', 'Exported by {{user}}', { ...RAW_TEXT, user: e.exportedBy })}`
                : ''}
              {' · '}
              {t('dataImportHistoryCounts', '{{sent}} sent, {{failed}} failed', { sent: e.sent, failed: e.failed })}
              {e.user ? ` · ${e.user}` : ''}
            </li>
          ))}
        </ul>
      </AccordionItem>
    </Accordion>
  );
}
