import React from 'react';
import { useTranslation } from 'react-i18next';
import { InlineNotification } from '@carbon/react';
import { RAW_TEXT } from '../constants';

interface Props {
  fileLocation?: string;
  sessionLocation?: string;
}

const sameName = (a?: string, b?: string) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/** Says so when the file was exported somewhere other than where the user is working. */
export default function LocationNotice({ fileLocation, sessionLocation }: Props) {
  const { t } = useTranslation();
  if (!fileLocation || !sessionLocation || sameName(fileLocation, sessionLocation)) return null;
  return (
    <InlineNotification
      kind="warning"
      lowContrast
      title={t(
        'dataImportLocationDiffers',
        'The file was exported at {{file}}; your session location is {{session}}. Records keep the location they were recorded with; only records without one get your session location.',
        { ...RAW_TEXT, file: fileLocation, session: sessionLocation },
      )}
    />
  );
}
