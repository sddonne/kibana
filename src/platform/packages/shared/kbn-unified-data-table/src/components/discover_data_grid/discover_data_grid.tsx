/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the "Elastic License
 * 2.0", the "GNU Affero General Public License v3.0 only", and the "Server Side
 * Public License v 1"; you may not use this file except in compliance with, at
 * your election, the "Elastic License 2.0", the "GNU Affero General Public
 * License v3.0 only", or the "Server Side Public License, v 1".
 */

import React, { useCallback, useContext, useImperativeHandle, useMemo, useRef } from 'react';
import { flushSync } from 'react-dom';
import useLatest from 'react-use/lib/useLatest';
import { css } from '@emotion/react';
import {
  EuiTablePagination,
  type EuiDataGridColumnActions,
  type EuiDataGridPaginationProps,
  type EuiDataGridSorting,
  type EuiDataGridStyle,
} from '@elastic/eui';
import { i18n } from '@kbn/i18n';
import {
  createDataGridColumnHelper,
  DataGrid,
  type DataGridCellAction,
  type DataGridCellRenderContext,
  type DataGridColumnResize,
  type DataGridColumnWidths,
  type DataGridControlColumn,
  type DataGridSorting,
  type DataGridValueType,
} from '@kbn/discover-data-grid';
import {
  getDataViewFieldFromDataSource,
  MAX_RENDERED_FIELD_VALUE_LENGTH,
  tryPrettyPrintJsonBlocks,
} from '@kbn/discover-utils';
import { formatFieldValueReact } from '@kbn/discover-utils/components';
import type { DataTableRecord } from '@kbn/discover-utils/types';
import type { CellActionFieldValue } from '@kbn/cell-actions';
import { DEFAULT_CONTROL_COLUMN_WIDTH, defaultTimeColumnWidth } from '../../constants';
import { UnifiedDataTableContext } from '../../table_context';
import { isSortable } from '../../hooks/use_sorting';
import { SOURCE_COLUMN } from '../../utils/columns';
import { CELL_CLASS } from '../../utils/get_render_cell_value';
import {
  deserializeHeaderRowHeight,
  getColumnHeader,
  OPEN_DETAILS,
  SELECT_ROW,
} from '../data_table_columns';
import { getSchemaByKbnType } from '../data_table_schema';
import {
  ActionsCell,
  ActionsHeaderLabel,
  getAdditionalRowControlColumns,
} from '../custom_control_columns';
import {
  DocumentSelectionCheckbox,
  SelectAllDocsOnPageCheckbox,
  togglePageSelection,
} from '../data_table_document_selection';
import { DocumentExpandButton } from '../data_table_expand_button';
import type { UnifiedDataTableProps } from '../data_table';
import { SourceDocument } from '../source_document';
import {
  SourceDocumentJsonMode,
  type SourceDocumentJsonModeProps,
} from '../source_document_json_mode';
import { SourcePopoverContent } from '../source_popover_content';
import { CustomCell } from './custom_cell';
import { getHeaderActions } from './get_header_actions';
import { useDefaultCellActions } from './use_default_cell_actions';
import { useTriggerActions } from './use_trigger_actions';

const columnHelper = createDataGridColumnHelper<DataTableRecord>();
const getDocumentId = (row: DataTableRecord) => row.id;
// Field names can also be inherited object properties, e.g. "constructor".
const getColumnOverride = <T,>(overrides: Record<string, T> | undefined, id: string) =>
  overrides && Object.hasOwn(overrides, id) ? overrides[id] : undefined;
// A field can have the same name as a control column.
const getFieldColumnId = (fieldName: string) => `field:${fieldName}`;
const getValueType = (schema: string | undefined): DataGridValueType => {
  switch (schema) {
    case 'numeric':
    case 'currency':
      return 'number';
    case 'datetime':
      return 'date';
    case 'boolean':
      return 'boolean';
    default:
      return 'text';
  }
};
const container = css({ display: 'flex', flexDirection: 'column', height: '100%' });

// ES|QL can return multiple results for one document. Reserve every document ID before
// assigning suffixes in source order so sorting, filtering and paging keep the same keys.
const createGetRowId = (sourceRows: DataTableRecord[]) => {
  const nextSuffix = new Map<string, number>();
  for (const { id } of sourceRows) {
    nextSuffix.set(id, 0);
  }
  if (nextSuffix.size === sourceRows.length) {
    return getDocumentId;
  }

  const duplicateIds = new Map<DataTableRecord, string>();
  for (const row of sourceRows) {
    let suffix = nextSuffix.get(row.id) ?? 0;
    if (suffix > 0) {
      while (nextSuffix.has(`${row.id}:${suffix}`)) {
        suffix++;
      }
      duplicateIds.set(row, `${row.id}:${suffix}`);
    }
    nextSuffix.set(row.id, suffix + 1);
  }
  return (row: DataTableRecord) => duplicateIds.get(row) ?? row.id;
};

// The grid gives its close callback to the renderer, while actions run in the footer.
const CellDetails = ({
  closeRef,
  closePopover,
  children,
}: {
  closeRef: React.RefObject<() => void>;
  closePopover: () => void;
  children: React.ReactNode;
}) => {
  useImperativeHandle(closeRef, () => closePopover, [closePopover]);
  return <>{children}</>;
};

interface DiscoverDataGridProps
  extends
    Pick<
      UnifiedDataTableProps,
      | 'cellActionsTriggerId'
      | 'cellActionsMetadata'
      | 'cellActionsHandling'
      | 'visibleCellActions'
      | 'rowAdditionalLeadingControls'
      | 'visibleRowLeadingControls'
      | 'externalCustomRenderers'
      | 'customGridColumnsConfiguration'
      | 'showColumnTokens'
      | 'isSortEnabled'
      | 'settings'
      | 'services'
      | 'onResize'
    >,
    Pick<
      SourceDocumentJsonModeProps,
      'selectedColumns' | 'shouldShowFieldHandler' | 'jsonModeSettings'
    > {
  headerRowHeightLines: number;
  sorting?: EuiDataGridSorting;
  maxDocFieldsDisplayed: number;
  gridStyle: Pick<EuiDataGridStyle, 'cellPadding' | 'fontSize'>;
  rowLineHeight?: string;
  isCompressed: boolean;
  sourceRows: DataTableRecord[];
  displayedRows: DataTableRecord[];
  visibleColumns: string[];
  setVisibleColumns: (columns: string[]) => void;
  isSummaryOnlyColumn: boolean;
  isInteractive: boolean;
  editField?: (fieldName: string) => void;
  showSelection: boolean;
  showExpand: boolean;
  pagination?: Required<EuiDataGridPaginationProps>;
  pageCount: number;
}

export const DiscoverDataGrid = ({
  sourceRows,
  displayedRows,
  visibleColumns,
  setVisibleColumns,
  isSummaryOnlyColumn,
  selectedColumns,
  shouldShowFieldHandler,
  maxDocFieldsDisplayed,
  jsonModeSettings,
  settings,
  services,
  onResize,
  cellActionsTriggerId,
  cellActionsMetadata,
  cellActionsHandling,
  visibleCellActions,
  externalCustomRenderers,
  customGridColumnsConfiguration,
  headerRowHeightLines,
  showColumnTokens,
  isSortEnabled = true,
  sorting,
  gridStyle: { cellPadding = 's', fontSize = 's' },
  rowLineHeight,
  isCompressed,
  isInteractive,
  editField,
  showSelection,
  showExpand,
  rowAdditionalLeadingControls,
  visibleRowLeadingControls,
  pagination,
  pageCount,
}: DiscoverDataGridProps) => {
  const {
    dataSource,
    dataView,
    documentsDisplayMode = 'table',
    selectedDocsState,
    valueToStringConverter,
  } = useContext(UnifiedDataTableContext);

  const getRowId = useMemo(() => createGetRowId(sourceRows), [sourceRows]);

  // The grid's display indexes are page-relative. UDT's copy and row controls use absolute indexes.
  const offset = pagination ? pagination.pageIndex * pagination.pageSize : 0;
  const pageSize = pagination?.pageSize;
  const pageRows = useMemo(
    () => (pageSize === undefined ? displayedRows : displayedRows.slice(offset, offset + pageSize)),
    [displayedRows, offset, pageSize]
  );

  const { fieldFormats, uiActions, toastNotifications, dataViewFieldEditor } = services;
  const fields = useMemo(
    () =>
      visibleColumns.map((fieldName) =>
        getDataViewFieldFromDataSource({ dataView, dataSource, fieldName })
      ),
    [dataView, dataSource, visibleColumns]
  );
  const allowActions = isInteractive && documentsDisplayMode !== 'json';
  const closeDetailsRef = useRef<() => void>(null);
  const closeBeforeExecute = useCallback(
    (action: DataGridCellAction): DataGridCellAction => ({
      ...action,
      onExecute: () => {
        // Release the focus trap and restore cell focus before the action opens its own UI.
        const close = closeDetailsRef.current;
        if (close) flushSync(close);
        action.onExecute();
      },
    }),
    []
  );
  const getDefaultActions = useDefaultCellActions(services, closeBeforeExecute);
  const triggerActions = useTriggerActions({
    fields,
    triggerId: allowActions ? cellActionsTriggerId : undefined,
    metadata: cellActionsMetadata,
    uiActions,
    toastNotifications,
  });

  // Read the latest selection without rebuilding the grid columns on every toggle.
  const selectionRef = useLatest(selectedDocsState);
  const controls = useMemo(() => {
    const result: Array<DataGridControlColumn<DataTableRecord>> = [];
    if (showSelection) {
      result.push({
        id: SELECT_ROW,
        ariaLabel: i18n.translate('unifiedDataTable.selectColumnHeader', {
          defaultMessage: 'Select column',
        }),
        header: <SelectAllDocsOnPageCheckbox rows={displayedRows} />,
        // Enter or Space on the header does what its checkbox does, as on the row cells. Without
        // documents on the page, there is nothing to select or announce.
        onHeaderActivate: pageRows.length
          ? () => {
              const pageDocIds = pageRows.map(({ id }) => id);
              return togglePageSelection(selectionRef.current, pageDocIds)
                ? i18n.translate('unifiedDataTable.grid.visibleRowsSelected', {
                    defaultMessage: 'All visible rows selected.',
                  })
                : i18n.translate('unifiedDataTable.grid.visibleRowsDeselected', {
                    defaultMessage: 'All visible rows deselected.',
                  });
            }
          : undefined,
        width: DEFAULT_CONTROL_COLUMN_WIDTH,
        renderCell: ({ row, displayIndex }) => (
          <DocumentSelectionCheckbox record={row} rowIndex={offset + displayIndex} />
        ),
        onActivate: ({ row, displayIndex }) => {
          const { isDocSelected, toggleDocSelection } = selectionRef.current;
          const wasSelected = isDocSelected(row.id);
          toggleDocSelection(row.id);

          const rowNumber = offset + displayIndex + 1;
          return wasSelected
            ? i18n.translate('unifiedDataTable.grid.documentDeselected', {
                defaultMessage: 'Document {rowNumber} deselected.',
                values: { rowNumber },
              })
            : i18n.translate('unifiedDataTable.grid.documentSelected', {
                defaultMessage: 'Document {rowNumber} selected.',
                values: { rowNumber },
              });
        },
      });
    }
    if (showExpand || rowAdditionalLeadingControls?.length) {
      // The profile's row controls follow the expand button, in the same column.
      const { columns: rowControls, totalWidth } = getAdditionalRowControlColumns(
        rowAdditionalLeadingControls,
        visibleRowLeadingControls
      );
      const width = (showExpand ? DEFAULT_CONTROL_COLUMN_WIDTH : 0) + totalWidth;
      result.push({
        id: OPEN_DETAILS,
        ariaLabel: i18n.translate('unifiedDataTable.actionsColumnHeader', {
          defaultMessage: 'Actions column',
        }),
        header: <ActionsHeaderLabel maxWidth={width} />,
        width,
        renderCell: ({ row, displayIndex }) => {
          const rowIndex = offset + displayIndex;
          return (
            <ActionsCell actions={rowControls} record={row} rowIndex={rowIndex}>
              {showExpand && <DocumentExpandButton record={row} rowNumber={rowIndex + 1} />}
            </ActionsCell>
          );
        },
      });
    }
    return result;
  }, [
    showSelection,
    showExpand,
    rowAdditionalLeadingControls,
    visibleRowLeadingControls,
    displayedRows,
    pageRows,
    offset,
    selectionRef,
  ]);

  const headerRowHeight = deserializeHeaderRowHeight(headerRowHeightLines);
  const sortedColumns = sorting?.columns;
  const rowsCount = displayedRows.length;
  const columns = useMemo(() => {
    const cellProps = { dataView, dataSource, fieldFormats };
    const hasEditDataViewPermission = () =>
      Boolean(dataViewFieldEditor?.userPermissions?.editIndexPattern());
    return visibleColumns.map((columnId, columnIndex) => {
      const field = fields[columnIndex];
      const registered = triggerActions?.[columnIndex];
      const columnSettings = settings?.columns?.[columnId];
      const renderer = getColumnOverride(externalCustomRenderers, columnId);
      const isSource = columnId === SOURCE_COLUMN;
      const { display, displayAsText, isTimeFieldColumn } = getColumnHeader({
        columnName: columnId,
        columnDisplay: columnSettings?.display,
        dataView,
        dataViewField: field,
        dataSource,
        documentsDisplayMode,
        isInteractive,
        showColumnTokens,
        headerRowHeight,
        sortedColumns,
      });
      const configure =
        documentsDisplayMode === 'json'
          ? undefined
          : getColumnOverride(customGridColumnsConfiguration, columnId);
      // The saved width goes to the grid's `columnWidths`, so that resetting it returns the column to
      // this default rather than to a width the user chose.
      const defaultWidth =
        isTimeFieldColumn && visibleColumns.length > 1 ? defaultTimeColumnWidth : undefined;
      const columnSchema = getSchemaByKbnType(field?.type);
      const isColumnSortable =
        isSortEnabled &&
        isSortable({ dataSource, columnName: columnId, columnSchema, dataViewField: field });
      // UDT's column commands, which profiles can turn off.
      const defaultActions: EuiDataGridColumnActions = {
        showHide: !isSummaryOnlyColumn && !isTimeFieldColumn,
        showMoveLeft: !isSummaryOnlyColumn,
        showMoveRight: !isSummaryOnlyColumn,
      };
      const configured = configure?.({
        column: {
          id: columnId,
          schema: columnSchema,
          display,
          displayAsText,
          initialWidth: defaultWidth,
          isResizable: isInteractive,
          isSortable: isColumnSortable,
          actions: defaultActions,
          visibleCellActions,
        },
        headerRowHeight,
      });
      const columnActions = configured?.actions ?? defaultActions;
      const width = configured?.initialWidth ?? defaultWidth;
      const visibleActions = configured?.visibleCellActions ?? visibleCellActions;
      const isExpandable =
        allowActions &&
        (configured?.isExpandable ?? (visibleActions !== undefined || Boolean(renderer)));
      // Profiles can clear actions without supplying EUI action components to the new grid.
      const hasActions = allowActions && configured?.cellActions?.length !== 0;
      const renderValue = (
        {
          row,
          value,
          displayIndex,
          isExpanded,
          closePopover,
        }: DataGridCellRenderContext<DataTableRecord, unknown>,
        isDetails: boolean
      ) => {
        if (isSource && documentsDisplayMode === 'json') {
          return (
            <SourceDocumentJsonMode
              row={row}
              {...cellProps}
              shouldShowFieldHandler={shouldShowFieldHandler}
              jsonModeSettings={jsonModeSettings}
              selectedColumns={selectedColumns}
            />
          );
        }

        const cellRef = isDetails ? undefined : registered?.getCellRef(row);
        if (renderer) {
          return (
            <CustomCell
              renderer={renderer}
              cellRef={cellRef}
              row={row}
              rowIndex={offset + displayIndex}
              columnId={columnId}
              colIndex={controls.length + columnIndex}
              isDetails={isDetails}
              isExpanded={isExpanded}
              closePopover={closePopover}
              hasPopoverCloseButton
              isExpandable={isExpandable}
              isCompressed={isCompressed}
              {...cellProps}
            />
          );
        }
        const useTopLevelObjectColumns = Boolean(
          !isSource &&
          value === undefined &&
          !field &&
          row.raw.fields &&
          !Object.hasOwn(row.raw.fields, columnId)
        );
        if (isSource || useTopLevelObjectColumns) {
          if (isDetails) {
            return (
              <SourcePopoverContent
                row={row}
                columnId={columnId}
                useTopLevelObjectColumns={useTopLevelObjectColumns}
                width="100%"
              />
            );
          }
          const summary = (
            <SourceDocument
              row={row}
              columnId={columnId}
              {...cellProps}
              shouldShowFieldHandler={shouldShowFieldHandler}
              maxEntries={maxDocFieldsDisplayed}
              isCompressed={isCompressed}
              isInteractive={isInteractive}
              useTopLevelObjectColumns={useTopLevelObjectColumns}
            />
          );
          return cellRef ? <span ref={cellRef}>{summary}</span> : summary;
        }

        const content = formatFieldValueReact({
          value:
            isDetails && field?.type === 'string' && typeof value === 'string'
              ? (tryPrettyPrintJsonBlocks(value) ?? value)
              : value,
          hit: row.raw,
          fieldFormats,
          dataView,
          field,
          options: { isInteractive },
          maxDisplayLength: isDetails ? undefined : MAX_RENDERED_FIELD_VALUE_LENGTH,
        });
        return isDetails ? (
          <div css={{ whiteSpace: 'pre-wrap' }}>{content}</div>
        ) : (
          <span className={CELL_CLASS} ref={cellRef}>
            {content}
          </span>
        );
      };
      const columnDisplayName = configured?.displayAsText ?? displayAsText;
      return columnHelper.accessor({
        id: getFieldColumnId(columnId),
        header: configured?.display ?? configured?.displayAsText ?? display ?? displayAsText,
        ariaLabel: columnDisplayName,
        sizing: {
          defaultWidth: width,
          grow: width ? 0 : 1,
          resizable: isInteractive && configured?.isResizable !== false,
        },
        sortable: configured?.isSortable ?? isColumnSortable,
        valueType: getValueType(configured?.schema ?? columnSchema),
        getValue: (row) => row.flattened[columnId],
        getTextValue: ({ displayIndex }) =>
          valueToStringConverter(offset + displayIndex, columnId).formattedString,
        getActions: hasActions
          ? ({ row, displayIndex, value }) => {
              const extra = registered
                ?.getActions(row, value as CellActionFieldValue)
                .map(closeBeforeExecute);
              if (extra && cellActionsHandling === 'replace') {
                return extra;
              }
              const defaults = getDefaultActions(columnId, field, row, offset + displayIndex);
              return extra ? [...defaults, ...extra] : defaults;
            }
          : undefined,
        visibleActions,
        // The grid only limits inline actions when the rest are available in cell details.
        renderDetails: isExpandable
          ? (context) => (
              <CellDetails closeRef={closeDetailsRef} closePopover={context.closePopover}>
                {renderValue(context, true)}
              </CellDetails>
            )
          : undefined,
        renderCell: (context) => renderValue(context, false),
        // Profiles that turn off a column's actions turn off UDT's header commands.
        headerActions:
          isInteractive && columnActions !== false
            ? getHeaderActions({
                fieldName: columnId,
                visibleColumns,
                setVisibleColumns,
                columnActions,
                columnDisplayName,
                field,
                dataView,
                savedWidth: getColumnOverride(settings?.columns, columnId)?.width ?? 0,
                rowsCount,
                toastNotifications,
                valueToStringConverter,
                onResize,
                editField,
                hasEditDataViewPermission,
              })
            : undefined,
      });
    });
  }, [
    visibleColumns,
    selectedColumns,
    shouldShowFieldHandler,
    maxDocFieldsDisplayed,
    jsonModeSettings,
    dataView,
    dataSource,
    controls.length,
    externalCustomRenderers,
    customGridColumnsConfiguration,
    headerRowHeight,
    showColumnTokens,
    sortedColumns,
    isSortEnabled,
    isCompressed,
    fields,
    allowActions,
    cellActionsHandling,
    visibleCellActions,
    closeBeforeExecute,
    getDefaultActions,
    triggerActions,
    settings,
    documentsDisplayMode,
    offset,
    valueToStringConverter,
    fieldFormats,
    isInteractive,
    dataViewFieldEditor,
    rowsCount,
    toastNotifications,
    onResize,
    editField,
    setVisibleColumns,
    isSummaryOnlyColumn,
  ]);

  const columnWidths = useMemo((): DataGridColumnWidths => {
    const widths: Record<string, number> = {};
    for (const fieldName of visibleColumns) {
      const width = getColumnOverride(settings?.columns, fieldName)?.width ?? 0;
      if (width > 0) {
        widths[getFieldColumnId(fieldName)] = width;
      }
    }
    return widths;
  }, [settings, visibleColumns]);

  const fieldNamesByColumnId = useMemo(
    () => new Map(visibleColumns.map((name) => [getFieldColumnId(name), name])),
    [visibleColumns]
  );

  const onColumnResize = useMemo(() => {
    if (!onResize) {
      return undefined;
    }
    return ({ columnId, width }: DataGridColumnResize) => {
      const fieldName = fieldNamesByColumnId.get(columnId);
      if (fieldName !== undefined) {
        onResize({ columnId: fieldName, width });
      }
    };
  }, [fieldNamesByColumnId, onResize]);

  // UDT sorts only by visible fields, so every sorted column maps back to its field.
  const gridSorting = useMemo((): DataGridSorting | undefined => {
    if (!isInteractive || !sorting) {
      return undefined;
    }
    return {
      columns: sorting.columns.map(({ id, direction }) => ({
        columnId: getFieldColumnId(id),
        direction,
      })),
      onSort: (sortColumns) =>
        sorting.onSort(
          sortColumns.flatMap(({ columnId, direction }) => {
            const id = fieldNamesByColumnId.get(columnId);
            return id === undefined ? [] : [{ id, direction }];
          })
        ),
    };
  }, [fieldNamesByColumnId, isInteractive, sorting]);

  return (
    <div css={container}>
      <DataGrid
        ariaLabel={i18n.translate('unifiedDataTable.grid.documents', {
          defaultMessage: 'Documents',
        })}
        data-test-subj="unifiedDataTableDiscoverGrid"
        density={{ cellPadding, fontSize: fontSize === 'l' ? 'm' : fontSize }}
        css={{
          '[role="gridcell"]': {
            lineHeight: rowLineHeight,
            // Keep the minimum cell height and row controls aligned with the first line.
            '--kbn-data-grid-line-height': '1lh',
          },
        }}
        columns={columns}
        leadingControlColumns={controls}
        rows={pageRows}
        getRowId={getRowId}
        columnWidths={columnWidths}
        onColumnResize={onColumnResize}
        sorting={gridSorting}
      />
      {pagination && (
        <EuiTablePagination
          activePage={pagination.pageIndex}
          pageCount={pageCount}
          itemsPerPage={pagination.pageSize}
          itemsPerPageOptions={pagination.pageSizeOptions}
          showPerPageOptions={pagination.pageSizeOptions.length > 0}
          onChangePage={pagination.onChangePage}
          onChangeItemsPerPage={pagination.onChangeItemsPerPage}
        />
      )}
    </div>
  );
};
