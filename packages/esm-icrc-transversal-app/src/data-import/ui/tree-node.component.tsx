import React, { memo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, IconButton, Tag } from '@carbon/react';
import { ChevronDown, ChevronRight, Code, TrashCan } from '@carbon/react/icons';
import { TreeNode } from '../lib/batch';
import { BatchStore, useItemEdited, useItemStatus, useItemWarning } from '../lib/store';
import { StatusTag } from './status-tag.component';
import { useDescribe, useFailureText } from './use-words';
import styles from './data-import.scss';

interface Props {
  store: BatchStore;
  node: TreeNode;
  depth: number;
  busy: boolean;
  onRemove: (key: string) => void;
  onViewJson: (key: string) => void;
}

/** Children are drawn this many at a time: one visit can hold thousands of observations. */
const CHILD_PAGE = 50;

function TreeNodeRow({ store, node, depth, busy, onRemove, onViewJson }: Props) {
  const { t } = useTranslation();
  const describe = useDescribe();
  const failureText = useFailureText();
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(CHILD_PAGE);
  const warning = useItemWarning(store, node.key);
  const edited = useItemEdited(store, node.key);
  const item = store.batch?.items.get(node.key);
  const status = useItemStatus(store, node.key);
  if (!item) return null;
  const { title, subtitle } = describe(item);
  const hasChildren = node.children.length > 0;
  return (
    <>
      <div className={styles.row} style={{ paddingLeft: `${depth * 1.5}rem` }} data-testid={`row-${node.key}`}>
        {hasChildren ? (
          <IconButton
            kind="ghost"
            size="sm"
            label={open ? t('dataImportCollapse', 'Collapse') : t('dataImportExpand', 'Expand')}
            onClick={() => setOpen(!open)}
          >
            {open ? <ChevronDown /> : <ChevronRight />}
          </IconButton>
        ) : (
          <span className={styles.spacer} />
        )}
        <Tag type={item.method === 'POST' ? 'teal' : 'cyan'} size="sm">
          {item.method === 'POST' ? t('dataImportNew', 'New') : t('dataImportEdit', 'Edit')}
        </Tag>
        <span className={styles.type}>{item.type}</span>
        <span className={styles.title}>{title}</span>
        <span className={styles.subtitle}>{subtitle}</span>
        {hasChildren && <span className={styles.count}>{node.children.length}</span>}
        <span className={styles.grow} />
        {warning && (
          <span title={warning.join('\n')}>
            <Tag type="warm-gray" size="sm">
              {t('dataImportPossibleDuplicate', 'Possible duplicate')}
            </Tag>
          </span>
        )}
        {edited && (
          <Tag type="blue" size="sm">
            {t('dataImportEditedTag', 'Edited')}
          </Tag>
        )}
        <StatusTag store={store} itemKey={node.key} />
        <IconButton
          kind="ghost"
          size="sm"
          label={t('dataImportViewJson', 'View JSON')}
          onClick={() => onViewJson(node.key)}
        >
          <Code />
        </IconButton>
        <IconButton
          kind="ghost"
          size="sm"
          label={t('dataImportRemoveRecord', 'Remove from the upload')}
          disabled={busy || status.state === 'uploading'}
          onClick={() => onRemove(node.key)}
        >
          <TrashCan />
        </IconButton>
      </div>
      {status.state === 'failed' && (
        <div className={styles.error} style={{ paddingLeft: `${depth * 1.5 + 3}rem` }}>
          {failureText(status)}
        </div>
      )}
      {open &&
        node.children
          .slice(0, shown)
          .map((child) => (
            <MemoRow key={child.key} {...{ store, depth: depth + 1, busy, onRemove, onViewJson }} node={child} />
          ))}
      {open && node.children.length > shown && (
        <div className={styles.row} style={{ paddingLeft: `${(depth + 1) * 1.5}rem` }}>
          <Button kind="ghost" size="sm" onClick={() => setShown(shown + CHILD_PAGE)}>
            {t('dataImportShowMore', 'Show {{count}} more', { count: node.children.length - shown })}
          </Button>
        </div>
      )}
    </>
  );
}

const MemoRow = memo(TreeNodeRow);
export default MemoRow;
