/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the "Elastic License
 * 2.0", the "GNU Affero General Public License v3.0 only", and the "Server Side
 * Public License v 1"; you may not use this file except in compliance with, at
 * your election, the "Elastic License 2.0", the "GNU Affero General Public
 * License v3.0 only", or the "Server Side Public License, v 1".
 */

import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { FocusEvent, KeyboardEvent, ReactNode } from 'react';
import { EuiIcon, EuiScreenReaderOnly, keys, useEuiMemoizedStyles } from '@elastic/eui';
import { tabbable } from 'tabbable';

import { getDataGridStyles } from './data_grid.styles';
import type { DataGridCellAddress, DataGridCommandResult } from './data_grid_api';
import {
  handleDataGridCellContentKeyDown,
  handleDataGridCellKeyDown,
} from './data_grid_cell_keyboard';
import type { DataGridColumn, DataGridHeaderAction } from './data_grid_column';
import {
  getDataGridColumnName,
  getDataGridColumnValueType,
  getDataGridCopyMarkers,
  getDataGridHeaderActions,
  getDataGridHeaderActivation,
  isDataGridColumnSortable,
  isDataGridControlColumn,
} from './data_grid_column';
import type { DataGridHeaderMenuCloseFocus } from './data_grid_header_menu';
import { DataGridHeaderMenu } from './data_grid_header_menu';
import { HEADER_ROW_ID } from './data_grid_navigation';
import type { DataGridSorting } from './data_grid_sorting';
import { getDataGridSortActions } from './data_grid_sorting';

interface DataGridHeaderCellProps<TRow extends object> {
  readonly column: DataGridColumn<TRow>;
  readonly columnIndex: number;
  readonly rowIds: readonly string[];
  readonly columnIds: readonly string[];
  /** A hidden header is only for assistive technology, so it is not a keyboard stop and has no menu. */
  readonly isHidden: boolean;
  readonly isActive: boolean;
  /** Without it, the header shows no sort and offers no sorting. */
  readonly sorting: DataGridSorting | undefined;
  /** Describes a sort by several columns, while the rows are sorted by several. */
  readonly sortDescriptionId: string | undefined;
  readonly children: ReactNode;
  /** Drawn at the header's inline end, for pointers only. */
  readonly resizeHandle?: ReactNode;
  readonly focusCell: (address: DataGridCellAddress) => Promise<DataGridCommandResult>;
  readonly registerCell: (
    address: DataGridCellAddress,
    element: HTMLDivElement | null,
    ownedOverlay?: HTMLElement | null
  ) => void;
  readonly activateFocusedCell: (address: DataGridCellAddress) => void;
  readonly announce: (message: string) => void;
  readonly announceCellContentEntered: () => void;
  readonly contentEntryHintId: string;
  readonly activationHintId: string;
  readonly headerMenuHintId: string;
}

/**
 * A column header in the header row, the first row of keyboard navigation. Enter opens its menu, if
 * it has one, or activates a control header that has an activation. Otherwise, like F2, it moves into
 * the header's content, as Enter does in a cell.
 */
export const DataGridHeaderCell = <TRow extends object>({
  column,
  columnIndex,
  rowIds,
  columnIds,
  isHidden,
  isActive,
  sorting,
  sortDescriptionId,
  children,
  resizeHandle,
  focusCell,
  registerCell,
  activateFocusedCell,
  announce,
  announceCellContentEntered,
  contentEntryHintId,
  activationHintId,
  headerMenuHintId,
}: DataGridHeaderCellProps<TRow>): React.ReactElement => {
  const styles = useEuiMemoizedStyles(getDataGridStyles);
  const address = useMemo(() => ({ rowId: HEADER_ROW_ID, columnId: column.id }), [column.id]);
  const menuPanelRef = useRef<HTMLElement | null>(null);
  // Removing the header with focus in its menu loses that focus, so the menu counts as the header's.
  const registerHeaderElement = useCallback(
    (element: HTMLDivElement | null) => registerCell(address, element, menuPanelRef.current),
    [address, registerCell]
  );
  const [hasContentTabStops, setHasContentTabStops] = useState(false);
  // Focus on the header or inside it, such as on its menu button, makes it the active cell.
  const onFocus = useCallback(
    (event: FocusEvent<HTMLDivElement>) => {
      activateFocusedCell(address);
      if (event.target === event.currentTarget) {
        setHasContentTabStops(tabbable(event.currentTarget).length > 0);
      }
    },
    [activateFocusedCell, address]
  );
  const returnFocusToHeader = useCallback(() => {
    void focusCell(address);
  }, [address, focusCell]);

  const activate = isHidden ? undefined : getDataGridHeaderActivation(column);
  const valueType = getDataGridColumnValueType(column);
  const sortDirection =
    valueType && sorting?.columns.find(({ columnId }) => columnId === column.id)?.direction;
  const actions = [
    ...(valueType && sorting
      ? getDataGridSortActions(sorting, column.id, {
          valueType,
          sortable: isDataGridColumnSortable(column),
        })
      : []),
    ...getDataGridHeaderActions(column),
  ];
  const hasMenu = !isHidden && actions.length > 0;
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const toggleMenu = useCallback(() => setIsMenuOpen((isOpen) => !isOpen), []);
  // Removing the menu with focus in it fires no blur event, so closing it sets where focus goes.
  const focusOnCloseRef = useRef<DataGridHeaderMenuCloseFocus>('none');
  const closeMenu = useCallback((focus: DataGridHeaderMenuCloseFocus) => {
    focusOnCloseRef.current = focus;
    setIsMenuOpen(false);
  }, []);
  useLayoutEffect(() => {
    if (isMenuOpen) {
      return;
    }
    const { current: focus } = focusOnCloseRef;
    focusOnCloseRef.current = 'none';
    if (focus === 'header') {
      returnFocusToHeader();
    }
  }, [isMenuOpen, returnFocusToHeader]);
  const runAction = useCallback(
    ({ onExecute, announcement }: DataGridHeaderAction) => {
      closeMenu('header');
      onExecute();
      if (announcement) {
        announce(announcement);
      }
    },
    [announce, closeMenu]
  );

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.target !== event.currentTarget) {
        handleDataGridCellContentKeyDown(event, returnFocusToHeader);
        return;
      }

      if (event.key === keys.ENTER && hasMenu) {
        event.preventDefault();
        setIsMenuOpen(true);
        return;
      }
      // Enter or Space activates a control header, as on its cells. Focus stays on the header, so the
      // result is announced.
      if (activate && (event.key === keys.ENTER || event.key === keys.SPACE)) {
        event.preventDefault();
        announce(activate());
        return;
      }

      handleDataGridCellKeyDown(event, {
        address,
        rowIds,
        columnIds,
        focusCell,
        onContentEntered: announceCellContentEntered,
      });
    },
    [
      activate,
      address,
      announce,
      announceCellContentEntered,
      columnIds,
      focusCell,
      hasMenu,
      returnFocusToHeader,
      rowIds,
    ]
  );

  // Describes what Enter does: open the menu, activate the header, or move into the content.
  let enterHintId: string | undefined;
  if (hasMenu) {
    enterHintId = headerMenuHintId;
  } else if (activate) {
    enterHintId = activationHintId;
  } else if (hasContentTabStops) {
    enterHintId = contentEntryHintId;
  }

  let ariaSort: 'ascending' | 'descending' | undefined;
  if (sortDirection && sorting?.columns.length === 1) {
    ariaSort = sortDirection === 'asc' ? 'ascending' : 'descending';
  }
  const describedBy = [sortDirection && sortDescriptionId, enterHintId].filter(Boolean).join(' ');
  const isControl = isDataGridControlColumn(column);
  const { start: copyStart, end: copyEnd } = getDataGridCopyMarkers(
    column,
    columnIndex,
    columnIds.length
  );

  return (
    <div
      ref={isHidden ? undefined : registerHeaderElement}
      role="columnheader"
      tabIndex={isHidden ? undefined : isActive ? 0 : -1}
      aria-colindex={columnIndex + 1}
      aria-label={isControl ? undefined : column.ariaLabel}
      aria-sort={ariaSort}
      aria-describedby={describedBy || undefined}
      css={[
        styles.headerCell,
        isControl && styles.controlHeaderCell,
        isMenuOpen && styles.headerCellMenuOpen,
      ]}
      onFocus={isHidden ? undefined : onFocus}
      onKeyDown={isHidden ? undefined : onKeyDown}
    >
      {copyStart}
      {isControl && (
        <EuiScreenReaderOnly>
          <span>{column.ariaLabel}</span>
        </EuiScreenReaderOnly>
      )}
      <div
        css={
          isControl
            ? styles.controlHeaderContent
            : [styles.headerContent, valueType === 'number' && styles.numberHeaderContent]
        }
      >
        {children}
      </div>
      {sortDirection && (
        <EuiIcon
          type={sortDirection === 'asc' ? 'sortUp' : 'sortDown'}
          color="text"
          aria-hidden={true}
          css={styles.headerSortArrow}
          data-test-subj="discoverDataGridHeaderSortArrow"
        />
      )}
      {hasMenu && (
        <DataGridHeaderMenu
          columnName={getDataGridColumnName(column)}
          actions={actions}
          isOpen={isMenuOpen}
          panelRef={menuPanelRef}
          onToggle={toggleMenu}
          onClose={closeMenu}
          onRun={runAction}
        />
      )}
      {copyEnd}
      {resizeHandle}
    </div>
  );
};
