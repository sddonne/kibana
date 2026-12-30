/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the "Elastic License
 * 2.0", the "GNU Affero General Public License v3.0 only", and the "Server Side
 * Public License v 1"; you may not use this file except in compliance with, at
 * your election, the "Elastic License 2.0", the "GNU Affero General Public
 * License v3.0 only", or the "Server Side Public License, v 1".
 */

import type { ToastsStart } from '@kbn/core/public';
import type { DataView, DataViewField } from '@kbn/data-views-plugin/common';
import type { DataGridHeaderAction } from '@kbn/discover-data-grid';
import { i18n } from '@kbn/i18n';
import type { ValueToStringConverter } from '../../types';
import { SOURCE_COLUMN } from '../../utils/columns';
import {
  copyColumnNameToClipboard,
  copyColumnValuesToClipboard,
} from '../../utils/copy_value_to_clipboard';
import { canEditDataViewField } from '../build_edit_field_button';
import type { UnifiedDataTableProps } from '../data_table';

interface HeaderActionsOptions {
  readonly fieldName: string;
  readonly columnDisplayName: string;
  readonly field: DataViewField | undefined;
  readonly dataView: DataView;
  readonly savedWidth: number;
  readonly rowsCount: number;
  readonly toastNotifications: ToastsStart;
  readonly valueToStringConverter: ValueToStringConverter;
  readonly onResize: UnifiedDataTableProps['onResize'];
  readonly editField?: (fieldName: string) => void;
  readonly hasEditDataViewPermission: () => boolean;
}

/** UDT's commands in a column header's menu, as EuiDataGrid's additional column actions. */
export const getHeaderActions = ({
  fieldName,
  columnDisplayName,
  field,
  dataView,
  savedWidth,
  rowsCount,
  toastNotifications,
  valueToStringConverter,
  onResize,
  editField,
  hasEditDataViewPermission,
}: HeaderActionsOptions): DataGridHeaderAction[] => {
  const actions: DataGridHeaderAction[] = [];
  if (onResize && savedWidth > 0) {
    actions.push({
      id: 'reset-width',
      label: i18n.translate('unifiedDataTable.grid.resetColumnWidthButton', {
        defaultMessage: 'Reset width',
      }),
      icon: 'refresh',
      announcement: i18n.translate('unifiedDataTable.grid.columnWidthResetAnnouncement', {
        defaultMessage: '{columnName} width reset.',
        values: { columnName: columnDisplayName },
      }),
      'data-test-subj': 'unifiedDataTableResetColumnWidth',
      onExecute: () => onResize({ columnId: fieldName, width: undefined }),
    });
  }
  if (fieldName !== SOURCE_COLUMN) {
    actions.push({
      id: 'copy-name',
      label: i18n.translate('unifiedDataTable.grid.copyColumnNameToClipBoardButton', {
        defaultMessage: 'Copy name',
      }),
      icon: 'copy',
      'data-test-subj': 'gridCopyColumnNameToClipBoardButton',
      onExecute: () => copyColumnNameToClipboard({ columnDisplayName, toastNotifications }),
    });
  }
  actions.push({
    id: 'copy-column',
    label: i18n.translate('unifiedDataTable.grid.copyColumnValuesToClipBoardButton', {
      defaultMessage: 'Copy column',
    }),
    icon: 'copy',
    'data-test-subj': 'gridCopyColumnValuesToClipBoardButton',
    onExecute: () => {
      void copyColumnValuesToClipboard({
        columnId: fieldName,
        columnDisplayName,
        toastNotifications,
        rowsCount,
        valueToStringConverter,
      });
    },
  });
  if (editField && field && canEditDataViewField({ hasEditDataViewPermission, dataView, field })) {
    actions.push({
      id: 'edit-field',
      label: i18n.translate('unifiedDataTable.grid.editFieldButton', {
        defaultMessage: 'Edit data view field',
      }),
      icon: 'pencil',
      'data-test-subj': 'gridEditFieldButton',
      onExecute: () => editField(field.name),
    });
  }
  return actions;
};
