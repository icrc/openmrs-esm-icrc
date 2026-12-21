import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { InlineLoading, InlineNotification, Modal, RadioButton, Search } from '@carbon/react';

interface Props<T> {
  open: boolean;
  heading: string;
  help: string;
  placeholder: string;
  confirmText: string;
  search(text: string): Promise<T[]>;
  idOf(item: T): string;
  labelOf(item: T): string;
  onConfirm(item: T): void;
  onCancel(): void;
}

const MIN_CHARS = 2;

export default function SearchPickerModal<T>({
  open,
  heading,
  help,
  placeholder,
  confirmText,
  search,
  idOf,
  labelOf,
  onConfirm,
  onCancel,
}: Props<T>) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [results, setResults] = useState<T[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [chosen, setChosen] = useState<T | null>(null);
  const latest = useRef(0);

  useEffect(() => {
    if (open) {
      setText('');
      setResults([]);
      setChosen(null);
      setFailed(false);
    }
  }, [open]);

  // A little after the user stops typing; only the last answer is used.
  useEffect(() => {
    if (!open || text.trim().length < MIN_CHARS) {
      setResults([]);
      return;
    }
    const mine = ++latest.current;
    setLoading(true);
    const timer = setTimeout(() => {
      search(text)
        .then((found) => mine === latest.current && (setResults(found), setFailed(false)))
        .catch(() => mine === latest.current && setFailed(true))
        .finally(() => mine === latest.current && setLoading(false));
    }, 400);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, open]);

  return (
    <Modal
      open={open}
      size="md"
      modalHeading={heading}
      primaryButtonText={confirmText}
      secondaryButtonText={t('dataImportCancel', 'Cancel')}
      primaryButtonDisabled={!chosen}
      onRequestClose={onCancel}
      onRequestSubmit={() => chosen && onConfirm(chosen)}
    >
      <p style={{ marginBottom: '1rem' }}>{help}</p>
      <Search
        size="md"
        labelText={t('dataImportSearch', 'Search')}
        placeholder={placeholder}
        value={text}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
          setText(e.target.value);
          setChosen(null);
        }}
      />
      {loading && <InlineLoading description={t('dataImportSearching', 'Searching…')} />}
      {failed && (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title={t('dataImportSearchFailed', 'The server could not be searched')}
        />
      )}
      {!loading && !failed && text.trim().length >= MIN_CHARS && results.length === 0 && (
        <p style={{ marginTop: '1rem' }}>{t('dataImportNoResults', 'No result found')}</p>
      )}
      <div role="radiogroup" style={{ marginTop: '1rem', maxHeight: '18rem', overflowY: 'auto' }}>
        {results.map((item) => (
          <RadioButton
            key={idOf(item)}
            id={`pick-${idOf(item)}`}
            name="pick-item"
            value={idOf(item)}
            checked={!!chosen && idOf(chosen) === idOf(item)}
            onChange={() => setChosen(item)}
            labelText={labelOf(item)}
          />
        ))}
      </div>
    </Modal>
  );
}
