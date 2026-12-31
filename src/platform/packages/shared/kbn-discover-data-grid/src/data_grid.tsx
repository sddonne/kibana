/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the "Elastic License
 * 2.0", the "GNU Affero General Public License v3.0 only", and the "Server Side
 * Public License v 1"; you may not use this file except in compliance with, at
 * your election, the "Elastic License 2.0", the "GNU Affero General Public
 * License v3.0 only", or the "Server Side Public License, v 1".
 */

import React, {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  keys,
  OverrideCopiedTabularContent,
  useEuiMemoizedStyles,
  useEuiTheme,
  useResizeObserver,
} from '@elastic/eui';
import { createColumnHelper, metaHelper, tableFeatures, useTable } from '@tanstack/react-table';
import type { Range } from '@tanstack/react-virtual';
import {
  defaultRangeExtractor,
  measureElement as defaultMeasureElement,
  observeElementRect,
  useVirtualizer,
} from '@tanstack/react-virtual';

import type { DataGridApi, DataGridCellAddress } from './data_grid_api';
import { useDataGridAnnouncements } from './data_grid_announcements';
import { DataGridCell } from './data_grid_cell';
import type { DataGridDetailsBoundary } from './data_grid_cell_details';
import type { DataGridColumn, DataGridControlColumn } from './data_grid_column';
import type { DataGridColumnResize, DataGridColumnWidths } from './data_grid_column_sizing';
import {
  createDataGridControlColumn,
  getDataGridCellTextValue,
  getDataGridColumnName,
  getDataGridColumnValue,
  getDataGridColumnValueType,
  isDataGridControlColumn,
} from './data_grid_column';
import { DataGridHeaderCell } from './data_grid_header_cell';
import {
  HEADER_ROW_ID,
  areDataGridCellAddressesEqual,
  getDataGridNavigationIntent,
  isDataGridHeaderAddress,
} from './data_grid_navigation';
import type { DataGridSorting } from './data_grid_sorting';
import { getDataGridSortDescription } from './data_grid_sorting';
import type { RowVirtualizer } from './data_grid_visible_rows';
import { endsAboveVisibleRows, getFirstRowInView } from './data_grid_visible_rows';
import {
  DEFAULT_DATA_GRID_ROW_HEIGHT,
  getCellActionsTabOverhang,
  getDataGridStyles,
} from './data_grid.styles';
import { useDataGridColumnLayout } from './use_data_grid_column_layout';
import {
  ROOM_ABOVE_ATTRIBUTE,
  useDataGridFirstRowTabRoom,
} from './use_data_grid_first_row_tab_room';
import { hasExplicitTextSelection, useDataGridFocus } from './use_data_grid_focus';
import type { DataGridScrollAnchor } from './use_data_grid_scroll_anchor';
import { useDataGridScrollAnchor } from './use_data_grid_scroll_anchor';

interface DataGridColumnMeta {
  readonly ariaLabel?: string;
}

const tableFeatureSet = tableFeatures({
  columnMeta: metaHelper<DataGridColumnMeta>(),
});

const DEFAULT_OVERSCAN = 5;

export interface DataGridVirtualizationOptions {
  readonly rows?: {
    readonly estimatedHeight?: number;
    readonly overscan?: number;
  };
}

/** How the grid's scroll viewport gets its height. */
export type DataGridViewport =
  /** Fills the height of its container, which needs a height of its own, up to the screen height. */
  | { readonly mode: 'fill' }
  /** Has a fixed height in pixels. */
  | { readonly mode: 'fixed'; readonly height: number };

const FILL_VIEWPORT: DataGridViewport = { mode: 'fill' };

/** Cell spacing and text size, from EUI tokens. */
export interface DataGridCellDensity {
  readonly cellPadding: 's' | 'm' | 'l';
  readonly fontSize: 's' | 'm';
}

const DEFAULT_DENSITY: DataGridCellDensity = { cellPadding: 's', fontSize: 's' };

/** Presentation options. Every option is optional and has a default. */
export interface DataGridAppearance {
  /** Lines between rows. Defaults to 'horizontal'. */
  readonly border?: 'horizontal' | 'none';
  /** Alternate row backgrounds. Defaults to true. */
  readonly stripes?: boolean;
  /** Row background on hover. Defaults to 'highlight'. */
  readonly rowHover?: 'highlight' | 'none';
  /** Header style. 'hidden' hides it visually but keeps it for assistive technology. Defaults to 'underline'. */
  readonly header?: 'underline' | 'shade' | 'hidden';
}

const DEFAULT_APPEARANCE: DataGridAppearance = {};

export interface DataGridProps<TRow extends object> {
  ariaLabel: string;
  columns: ReadonlyArray<DataGridColumn<TRow>>;
  leadingControlColumns?: ReadonlyArray<DataGridControlColumn<TRow>>;
  rows: readonly TRow[];
  getRowId: (row: TRow) => string;
  columnWidths?: DataGridColumnWidths;
  onColumnResize?: (resize: DataGridColumnResize) => void;
  sorting?: DataGridSorting;
  viewport?: DataGridViewport;
  initialScrollAnchor?: DataGridScrollAnchor;
  onScrollAnchorChange?: (anchor: DataGridScrollAnchor) => void;
  virtualization?: DataGridVirtualizationOptions;
  apiRef?: React.Ref<DataGridApi | null>;
  density?: DataGridCellDensity;
  appearance?: DataGridAppearance;
  className?: string;
  'data-test-subj'?: string;
}

const assertUniqueIds = (ids: readonly string[], subject: string): void => {
  const seenIds = new Set<string>();
  for (const id of ids) {
    if (id.length === 0) {
      throw new Error(`Data grid ${subject} IDs must not be empty.`);
    }
    if (seenIds.has(id)) {
      throw new Error(`Data grid ${subject} ID "${id}" must be unique.`);
    }
    seenIds.add(id);
  }
};

/**
 * Builds one ordered list of columns, control columns first, for navigation, focus, sizing and
 * rendering, and the lookups derived from it.
 */
const createDataGridColumnModel = <TRow extends object>(
  columns: ReadonlyArray<DataGridColumn<TRow>>,
  leadingControlColumns: ReadonlyArray<DataGridControlColumn<TRow>> = []
) => {
  const allColumns = [...leadingControlColumns.map(createDataGridControlColumn), ...columns];
  const columnIds = allColumns.map(({ id }) => id);
  assertUniqueIds(columnIds, 'column');

  const columnsById = new Map(allColumns.map((column) => [column.id, column] as const));
  const getColumn = (id: string): DataGridColumn<TRow> => {
    const column = columnsById.get(id);
    if (!column) {
      throw new Error(`Cannot resolve data grid column "${id}".`);
    }
    return column;
  };

  const columnHelper = createColumnHelper<typeof tableFeatureSet, TRow>();
  const tableColumns = columnHelper.columns(
    allColumns.map((column) =>
      columnHelper.accessor((row) => getDataGridColumnValue(column, row), {
        id: column.id,
        header: () => column.header,
        meta: { ariaLabel: column.ariaLabel },
      })
    )
  );

  return { allColumns, columnIds, getColumn, tableColumns };
};

export const DataGrid = <TRow extends object>({
  ariaLabel,
  columns,
  leadingControlColumns,
  rows,
  getRowId,
  columnWidths,
  onColumnResize,
  sorting,
  viewport = FILL_VIEWPORT,
  initialScrollAnchor,
  onScrollAnchorChange,
  virtualization,
  apiRef,
  density = DEFAULT_DENSITY,
  appearance = DEFAULT_APPEARANCE,
  className,
  'data-test-subj': dataTestSubj,
}: DataGridProps<TRow>): React.ReactElement => {
  if (ariaLabel.trim().length === 0) {
    throw new Error('DataGrid requires a non-empty accessible name.');
  }
  if (columns.length === 0) {
    throw new Error('DataGrid requires at least one column.');
  }

  const themeContext = useEuiTheme();
  const styles = useEuiMemoizedStyles(getDataGridStyles);
  const sortDescriptionId = useId();
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const startTabGuardRef = useRef<HTMLSpanElement>(null);
  const endTabGuardRef = useRef<HTMLSpanElement>(null);
  const [headerRowGroupElement, setHeaderRowGroupElement] = useState<HTMLDivElement | null>(null);
  const { height: headerHeight } = useResizeObserver(headerRowGroupElement, 'height');
  const cellActionsTabOverhang = parseFloat(getCellActionsTabOverhang(themeContext));
  const {
    border = 'horizontal',
    stripes = true,
    rowHover = 'highlight',
    header: headerStyle = 'underline',
  } = appearance;
  const isHeaderHidden = headerStyle === 'hidden';
  const {
    estimatedHeight: estimatedRowHeight = DEFAULT_DATA_GRID_ROW_HEIGHT,
    overscan: rowOverscan = DEFAULT_OVERSCAN,
  } = virtualization?.rows ?? {};

  const { allColumns, columnIds, getColumn, tableColumns } = useMemo(
    () => createDataGridColumnModel(columns, leadingControlColumns),
    [columns, leadingControlColumns]
  );

  const table = useTable({
    features: tableFeatureSet,
    columns: tableColumns,
    data: rows,
    getRowId,
  });

  const headerGroups = table.getHeaderGroups();
  const tableRows = table.getRowModel().rows;
  const rowIds = useMemo(() => {
    const ids = tableRows.map(({ id }) => id);
    assertUniqueIds(ids, 'row');
    return ids;
  }, [tableRows]);
  const getVirtualItemKey = useCallback(
    (index: number): string => {
      const row = tableRows[index];
      if (!row) {
        throw new Error(`Cannot resolve the data grid row at index ${index}.`);
      }
      return row.id;
    },
    [tableRows]
  );
  // The header row, while it is shown, is the first row of keyboard navigation.
  const navigationRowIds = useMemo(
    () => (isHeaderHidden ? rowIds : [HEADER_ROW_ID, ...rowIds]),
    [isHeaderHidden, rowIds]
  );
  const rowVirtualizerRef = useRef<RowVirtualizer | null>(null);
  const scrollToRow = useCallback(
    (rowId: string): boolean => {
      // The header row sticks to the top of the grid.
      if (rowId === HEADER_ROW_ID) {
        return true;
      }
      const rowVirtualizer = rowVirtualizerRef.current;
      const rowIndex = rowIds.indexOf(rowId);
      if (!rowVirtualizer || rowIndex < 0) {
        return false;
      }
      try {
        if (rowVirtualizer.getOffsetForIndex(rowIndex, 'auto') === undefined) {
          return false;
        }
        // Scrolling to the index, not to its current offset, keeps the row in view while the rows
        // before it are measured for the first time and change size.
        rowVirtualizer.scrollToIndex(rowIndex, { align: 'auto' });
        return true;
      } catch {
        return false;
      }
    },
    [rowIds]
  );

  const getFirstRowIdInView = useCallback((): string | undefined => {
    const rowVirtualizer = rowVirtualizerRef.current;
    const item = rowVirtualizer ? getFirstRowInView(rowVirtualizer) : undefined;
    return item && rowIds[item.index];
  }, [rowIds]);

  const {
    liveRegion,
    contentEntryHint,
    contentEntryHintId,
    detailsEntryHint,
    detailsEntryHintId,
    activationHint,
    activationHintId,
    headerMenuHint,
    headerMenuHintId,
    announce,
    announceCopySuccess,
    announceCopyFailure,
    announceCopyNoValue,
    announceCommandFailure,
    announceRowsBecameEmpty,
    announceCellContentEntered,
  } = useDataGridAnnouncements();
  const focus = useDataGridFocus({
    rowIds: navigationRowIds,
    columnIds,
    gridRef: scrollContainerRef,
    scrollToRow,
    getFirstRowIdInView,
    onCommandFailure: announceCommandFailure,
    onRowsBecameEmpty: announceRowsBecameEmpty,
  });

  // Keeps the active row rendered while it is scrolled out of the virtual window, so the focused cell,
  // or focused content inside it, never loses DOM focus to virtualization. Rows stay in index order,
  // which keeps reading and copy order logical. Before focus first enters the grid, there is nothing
  // to keep.
  const activeRowIndex =
    focus.activeCell && focus.hasEntered ? rowIds.indexOf(focus.activeCell.rowId) : -1;
  const extractRowRange = useCallback(
    (range: Range): number[] => {
      const indexes = defaultRangeExtractor(range);
      return activeRowIndex < 0 || indexes.includes(activeRowIndex)
        ? indexes
        : [...indexes, activeRowIndex].sort((first, second) => first - second);
    },
    [activeRowIndex]
  );

  const {
    initialOffset: initialScrollOffset,
    estimateSize: estimateRowSize,
    onChange: reportScrollAnchor,
  } = useDataGridScrollAnchor({
    rowIds,
    estimatedRowHeight,
    initialScrollAnchor,
    onScrollAnchorChange,
  });

  const { getResizeHandlers, isColumnResizable, setAvailableWidth } = useDataGridColumnLayout({
    columns: allColumns,
    columnWidths,
    onColumnResize,
    gridRef: scrollContainerRef,
  });

  const { updateFirstRowTabRoom } = useDataGridFirstRowTabRoom({
    gridRef: scrollContainerRef,
    isHeaderHidden,
    hasRows: tableRows.length > 0,
  });

  const rowVirtualizer = useVirtualizer({
    count: tableRows.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: estimateRowSize,
    getItemKey: getVirtualItemKey,
    overscan: rowOverscan,
    rangeExtractor: extractRowRange,
    scrollMargin: headerHeight,
    // Scrolling to a row, as focusing one of its cells does, leaves room below the header for the
    // cell's actions tab, as the cells' scroll margin does.
    scrollPaddingStart: headerHeight + cellActionsTabOverhang,
    initialOffset: initialScrollOffset,
    initialRect: { width: 0, height: viewport.mode === 'fixed' ? viewport.height : 0 },
    observeElementRect: (virtualizer, onRect) =>
      observeElementRect(virtualizer, (rect) => {
        setAvailableWidth(rect.width);
        updateFirstRowTabRoom();
        onRect(rect);
      }),
    // Display scaling and page zoom can give a row a fractional height, such as 32.4px at 250%.
    // TanStack rounds the heights it observes to whole pixels, so rows would overlap or leave a gap
    // that shows the grid's background, and the last row could end below the body, making a grid
    // that fits its rows scroll. The exact height keeps every row in its slot.
    measureElement: (row, entry, virtualizer) =>
      entry ? entry.borderBoxSize[0].blockSize : defaultMeasureElement(row, entry, virtualizer),
    onChange: (virtualizer) => {
      updateFirstRowTabRoom();
      reportScrollAnchor(virtualizer);
    },
    directDomUpdates: true,
  });
  // Keeps the content still when any row above the visible rows changes size. TanStack's default
  // rule misses rows under the sticky header, and rows it already measured while the grid scrolls up.
  rowVirtualizer.shouldAdjustScrollPositionOnItemSizeChange = endsAboveVisibleRows;
  rowVirtualizerRef.current = rowVirtualizer;
  const virtualRows = rowVirtualizer.getVirtualItems();
  // The virtualizer sizes the rows' container in a layout effect of its own, and reports its first
  // change once it has measured the grid. A header shown or hidden, or rows added or removed, make no
  // change for it to report, so the first row's tab room is checked after that effect.
  useLayoutEffect(updateFirstRowTabRoom, [isHeaderHidden, tableRows.length, updateFirstRowTabRoom]);

  useImperativeHandle(apiRef, () => focus.api, [focus.api]);

  const [detailsCell, setDetailsCell] = useState<DataGridCellAddress | null>(null);
  if (detailsCell && !areDataGridCellAddressesEqual(detailsCell, focus.activeCell)) {
    setDetailsCell(null);
  }

  // The grid's body, below its sticky header or the room it lends above its first row, and clear of
  // its scrollbars. Details open over the part of their cell inside it and keep inside its inline
  // range, as its actions tab does.
  const getDetailsBoundary = useCallback((): DataGridDetailsBoundary | undefined => {
    const gridElement = scrollContainerRef.current;
    if (!gridElement) {
      return undefined;
    }
    const { top, left } = gridElement.getBoundingClientRect();
    const roomHeight = gridElement.hasAttribute(ROOM_ABOVE_ATTRIBUTE) ? cellActionsTabOverhang : 0;
    return {
      top: top + roomHeight + headerHeight,
      right: left + gridElement.clientWidth,
      bottom: top + gridElement.clientHeight,
      left,
    };
  }, [cellActionsTabOverhang, headerHeight]);

  const headerRowStyles = [
    styles.headerRow,
    headerStyle === 'shade' && styles.headerRowShade,
    (headerStyle === 'underline' || border === 'horizontal') && styles.headerRowUnderline,
  ];
  const rowStyles = [
    styles.row,
    border === 'horizontal' && styles.rowBorder,
    stripes && styles.rowStripes,
    rowHover === 'highlight' && styles.rowHover,
    stripes && rowHover === 'highlight' && styles.rowStripesHover,
  ];

  const isActiveCellMounted = Boolean(
    focus.activeCell &&
    (isDataGridHeaderAddress(focus.activeCell) ||
      virtualRows.some(({ index }) => tableRows[index]?.id === focus.activeCell?.rowId))
  );
  const activeHeaderColumnId =
    focus.activeCell && isDataGridHeaderAddress(focus.activeCell)
      ? focus.activeCell.columnId
      : undefined;
  // A column the grid does not render, but the rows are sorted by, is named by its ID.
  const sortDescription =
    sorting && sorting.columns.length > 1
      ? getDataGridSortDescription(sorting.columns, (columnId) => {
          const column = allColumns.find(({ id }) => id === columnId);
          return column ? getDataGridColumnName(column) : columnId;
        })
      : undefined;

  const onGridFocus = useCallback(
    (event: React.FocusEvent<HTMLDivElement>) => {
      if (
        event.target === event.currentTarget &&
        event.currentTarget.matches(':focus-visible') &&
        focus.activeCell &&
        navigationRowIds.includes(focus.activeCell.rowId) &&
        columnIds.includes(focus.activeCell.columnId)
      ) {
        focus.enterGrid();
      }
    },
    [columnIds, focus, navigationRowIds]
  );
  const onGridKeyDownCapture = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.target !== event.currentTarget || !focus.activeCell) {
        return;
      }

      const navigationIntent = getDataGridNavigationIntent(
        { rowIds: navigationRowIds, columnIds },
        focus.activeCell,
        event.key,
        event.ctrlKey || event.metaKey
      );
      if (!navigationIntent.handled) {
        return;
      }

      event.preventDefault();
      void focus.focusCell(navigationIntent.target ?? focus.activeCell);
    },
    [columnIds, focus, navigationRowIds]
  );

  // Redirects focus entering through a Tab guard to the logical tab stop. A guard focused by the Tab
  // hand-off below keeps focus so that the browser's default Tab continues from it.
  const onTabGuardFocus = useCallback(
    ({ relatedTarget }: React.FocusEvent<HTMLSpanElement>) => {
      if (relatedTarget && scrollContainerRef.current?.contains(relatedTarget)) {
        return;
      }
      focus.enterGrid();
    },
    [focus]
  );

  // Hands Tab and Shift+Tab to the matching guard, so that focusables rendered inside cells are
  // never Tab stops. Tab already handled inside a cell's content, and events from consumer portals,
  // are left alone.
  const onGridKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
    const { key, shiftKey, target, currentTarget } = event;
    if (
      key !== keys.TAB ||
      event.defaultPrevented ||
      !(target instanceof Node) ||
      !currentTarget.contains(target)
    ) {
      return;
    }
    const guard = shiftKey ? startTabGuardRef.current : endTabGuardRef.current;
    guard?.focus({ preventScroll: true });
  }, []);

  // Copies the cell that has focus itself. The copy event may not reach the cell: Firefox sends it to
  // the page body when nothing is selected, and Firefox and Chromium send it to the caret that a click
  // leaves in the cell's text. So the grid listens on the document, and checks where focus is. Text
  // selected anywhere is left to the browser and to EUI's tabular copy.
  const { getFocusedCell } = focus;
  useEffect(() => {
    const copyFocusedCell = (event: ClipboardEvent) => {
      const { clipboardData } = event;
      const address = getFocusedCell();
      // A header has no value of its own, so copying from it is left to the browser.
      if (
        !clipboardData ||
        !address ||
        isDataGridHeaderAddress(address) ||
        hasExplicitTextSelection()
      ) {
        return;
      }

      try {
        const column = getColumn(address.columnId);
        const row = table.getRow(address.rowId);
        const textValue = getDataGridCellTextValue(
          column,
          {
            row: row.original,
            rowId: row.id,
            columnId: column.id,
            displayIndex: row.getDisplayIndex(),
          },
          row.getValue(column.id)
        );
        // A control cell has no value.
        if (textValue === undefined) {
          announceCopyNoValue();
          return;
        }
        clipboardData.setData('text/plain', textValue);
        event.preventDefault();
        announceCopySuccess();
      } catch {
        announceCopyFailure();
      }
    };

    document.addEventListener('copy', copyFocusedCell);
    return () => document.removeEventListener('copy', copyFocusedCell);
  }, [
    announceCopyFailure,
    announceCopyNoValue,
    announceCopySuccess,
    getColumn,
    getFocusedCell,
    table,
  ]);

  const getCellStyles = (column: DataGridColumn<TRow>) => {
    if (isDataGridControlColumn(column)) {
      return styles.controlCell;
    }
    return getDataGridColumnValueType(column) === 'number' ? styles.numberCell : styles.cell;
  };

  return (
    <>
      <OverrideCopiedTabularContent>
        <span ref={startTabGuardRef} tabIndex={0} css={styles.tabGuard} onFocus={onTabGuardFocus} />
        <div
          ref={scrollContainerRef}
          role="grid"
          tabIndex={isActiveCellMounted ? -1 : 0}
          aria-label={ariaLabel}
          aria-colcount={allColumns.length}
          aria-rowcount={headerGroups.length + tableRows.length}
          className={className}
          data-test-subj={dataTestSubj}
          css={[
            styles.grid,
            viewport.mode === 'fill' && styles.fillViewport,
            styles.cellPadding[density.cellPadding],
            styles.fontSize[density.fontSize],
          ]}
          style={{
            blockSize: viewport.mode === 'fixed' ? viewport.height : undefined,
            scrollPaddingBlockStart: headerHeight,
          }}
          onFocus={onGridFocus}
          onKeyDownCapture={onGridKeyDownCapture}
          onKeyDown={onGridKeyDown}
        >
          <div
            ref={isHeaderHidden ? undefined : setHeaderRowGroupElement}
            role="rowgroup"
            css={isHeaderHidden ? styles.hiddenHeaderRowGroup : styles.headerRowGroup}
          >
            {headerGroups.map((headerGroup, headerGroupIndex) => (
              <div
                key={headerGroup.id}
                role="row"
                aria-rowindex={headerGroupIndex + 1}
                css={headerRowStyles}
              >
                {headerGroup.headers.map((header, columnIndex) => {
                  const column = getColumn(header.column.id);
                  return (
                    <DataGridHeaderCell
                      key={header.id}
                      column={column}
                      columnIndex={columnIndex}
                      rowIds={navigationRowIds}
                      columnIds={columnIds}
                      isHidden={isHeaderHidden}
                      isActive={column.id === activeHeaderColumnId}
                      sorting={sorting}
                      sortDescriptionId={sortDescription ? sortDescriptionId : undefined}
                      resizeHandle={
                        !isHeaderHidden &&
                        isColumnResizable(columnIndex) && (
                          <div
                            css={styles.resizeHandle}
                            data-resize-handle={column.id}
                            {...getResizeHandlers(column.id)}
                          />
                        )
                      }
                      focusCell={focus.focusCell}
                      registerCell={focus.registerCell}
                      activateFocusedCell={focus.activateFocusedCell}
                      announce={announce}
                      announceCellContentEntered={announceCellContentEntered}
                      contentEntryHintId={contentEntryHintId}
                      activationHintId={activationHintId}
                      headerMenuHintId={headerMenuHintId}
                    >
                      {header.isPlaceholder ? null : <table.FlexRender header={header} />}
                    </DataGridHeaderCell>
                  );
                })}
              </div>
            ))}
          </div>

          <div ref={rowVirtualizer.containerRef} role="rowgroup" css={styles.virtualCanvas}>
            {virtualRows.map((virtualRow) => {
              const row = tableRows[virtualRow.index];
              if (!row) {
                throw new Error(`Cannot render the data grid row at index ${virtualRow.index}.`);
              }
              // Cells get the active cell and the open details as booleans, so that a change to either
              // renders only the cells it concerns.
              const activeColumnId =
                focus.activeCell?.rowId === row.id ? focus.activeCell.columnId : undefined;
              const detailsColumnId =
                detailsCell?.rowId === row.id ? detailsCell.columnId : undefined;

              return (
                <div
                  key={row.id}
                  ref={rowVirtualizer.measureElement}
                  role="row"
                  aria-rowindex={headerGroups.length + virtualRow.index + 1}
                  data-index={virtualRow.index}
                  data-striped={virtualRow.index % 2 === 1}
                  css={rowStyles}
                >
                  {row.getAllCells().map((cell, columnIndex) => {
                    const column = getColumn(cell.column.id);
                    return (
                      <DataGridCell
                        key={cell.id}
                        rowId={row.id}
                        columnId={column.id}
                        row={row.original}
                        displayIndex={row.getDisplayIndex()}
                        column={column}
                        value={cell.getValue()}
                        columnIndex={columnIndex}
                        rowIds={navigationRowIds}
                        columnIds={columnIds}
                        isActive={column.id === activeColumnId}
                        isDetailsOpen={column.id === detailsColumnId}
                        cellStyles={getCellStyles(column)}
                        focusCell={focus.focusCell}
                        registerCell={focus.registerCell}
                        activateFocusedCell={focus.activateFocusedCell}
                        setDetailsCell={setDetailsCell}
                        getDetailsBoundary={getDetailsBoundary}
                        detailsContainerRef={scrollContainerRef}
                        announce={announce}
                        announceCellContentEntered={announceCellContentEntered}
                        contentEntryHintId={contentEntryHintId}
                        detailsEntryHintId={detailsEntryHintId}
                        activationHintId={activationHintId}
                      />
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
        <span ref={endTabGuardRef} tabIndex={0} css={styles.tabGuard} onFocus={onTabGuardFocus} />
      </OverrideCopiedTabularContent>
      {liveRegion}
      {contentEntryHint}
      {detailsEntryHint}
      {activationHint}
      {headerMenuHint}
      {sortDescription && (
        <span id={sortDescriptionId} hidden>
          {sortDescription}
        </span>
      )}
    </>
  );
};
