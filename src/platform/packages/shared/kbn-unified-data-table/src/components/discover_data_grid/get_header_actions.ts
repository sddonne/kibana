/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the "Elastic License
 * 2.0", the "GNU Affero General Public License v3.0 only", and the "Server Side
 * Public License v 1"; you may not use this file except in compliance with, at
 * your election, the "Elastic License 2.0", the "GNU Affero General Public
 * License v3.0 only", or the "Server Side Public License, v 1".
 */

import type { EuiDataGridColumnActions } from '@elastic/eui';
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
  readonly visibleColumns: string[];
  readonly setVisibleColumns: (columns: string[]) => void;
  readonly columnActions: EuiDataGridColumnActions;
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

/** UDT's commands in a column header's menu. */
export const getHeaderActions = ({
  fieldName,
  visibleColumns,
  setVisibleColumns,
  columnActions,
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
  if (columnActions.showHide !== false) {
    actions.push({
      id: 'remove-column',
      label: i18n.translate('unifiedDataTable.removeColumnLabel', {
        defaultMessage: 'Remove column',
      }),
      icon: 'cross',
      'data-test-subj': 'unifiedDataTableRemoveColumn',
      onExecute: () => setVisibleColumns(visibleColumns.filter((column) => column !== fieldName)),
    });
  }
  const columnIndex = visibleColumns.indexOf(fieldName);
  const moveColumn = (offset: -1 | 1) => {
    const columns = [...visibleColumns];
    columns[columnIndex] = columns[columnIndex + offset];
    columns[columnIndex + offset] = fieldName;
    setVisibleColumns(columns);
  };
  if (columnActions.showMoveLeft !== false) {
    actions.push({
      id: 'move-left',
      label: i18n.translate('unifiedDataTable.grid.moveColumnLeftButton', {
        defaultMessage: 'Move left',
      }),
      icon: 'sortLeft',
      disabled: columnIndex === 0,
      onExecute: () => moveColumn(-1),
    });
  }
  if (columnActions.showMoveRight !== false) {
    actions.push({
      id: 'move-right',
      label: i18n.translate('unifiedDataTable.grid.moveColumnRightButton', {
        defaultMessage: 'Move right',
      }),
      icon: 'sortRight',
      disabled: columnIndex === visibleColumns.length - 1,
      onExecute: () => moveColumn(1),
    });
  }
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
