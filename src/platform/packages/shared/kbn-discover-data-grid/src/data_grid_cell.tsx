/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the "Elastic License
 * 2.0", the "GNU Affero General Public License v3.0 only", and the "Server Side
 * Public License v 1"; you may not use this file except in compliance with, at
 * your election, the "Elastic License 2.0", the "GNU Affero General Public
 * License v3.0 only", or the "Server Side Public License, v 1".
 */

import React, { memo, useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { FocusEvent, KeyboardEvent, ReactNode, RefObject } from 'react';
import type { SerializedStyles } from '@emotion/react';
import { keys } from '@elastic/eui';
import { tabbable } from 'tabbable';

import type { DataGridCellAddress, DataGridCommandResult } from './data_grid_api';
import { DataGridCellActions } from './data_grid_cell_actions';
import {
  handleDataGridCellContentKeyDown,
  handleDataGridCellKeyDown,
} from './data_grid_cell_keyboard';
import type { DataGridDetailsBoundary, DataGridDetailsCloseFocus } from './data_grid_cell_details';
import { DataGridCellDetails } from './data_grid_cell_details';
import type { DataGridColumn } from './data_grid_column';
import {
  NO_CELL_ACTIONS,
  getDataGridCellActions,
  getDataGridCellActivation,
  getDataGridCellTabActions,
  getDataGridCopyMarkers,
  hasDataGridCellDetails,
  isDataGridRowHeaderColumn,
  mayShowDataGridCellActions,
  renderDataGridCell,
  renderDataGridCellDetails,
} from './data_grid_column';
import { hasExplicitTextSelection, scrollElementIntoView } from './use_data_grid_focus';

interface DataGridCellProps<TRow extends object> {
  readonly rowId: string;
  readonly columnId: string;
  readonly row: TRow;
  readonly displayIndex: number;
  readonly column: DataGridColumn<TRow>;
  readonly value: unknown;
  readonly columnIndex: number;
  readonly rowIds: readonly string[];
  readonly columnIds: readonly string[];
  readonly isActive: boolean;
  readonly isDetailsOpen: boolean;
  readonly cellStyles: SerializedStyles;
  readonly focusCell: (address: DataGridCellAddress) => Promise<DataGridCommandResult>;
  readonly registerCell: (
    address: DataGridCellAddress,
    element: HTMLDivElement | null,
    ownedOverlay?: HTMLElement | null
  ) => void;
  readonly activateFocusedCell: (address: DataGridCellAddress) => void;
  readonly setDetailsCell: (address: DataGridCellAddress | null) => void;
  readonly getDetailsBoundary: () => DataGridDetailsBoundary | undefined;
  /** The grid's scroll container, which holds the details' boundary. */
  readonly detailsContainerRef: RefObject<HTMLDivElement>;
  readonly announce: (message: string) => void;
  readonly announceCellContentEntered: () => void;
  readonly contentEntryHintId: string;
  readonly detailsEntryHintId: string;
  readonly activationHintId: string;
}

/** Where focus is, relative to the cell: elsewhere, on the gridcell, or inside its content. */
type CellFocus = 'outside' | 'cell' | 'content';

const DataGridCellComponent = <TRow extends object>({
  rowId,
  columnId,
  row,
  displayIndex,
  column,
  value,
  columnIndex,
  rowIds,
  columnIds,
  isActive,
  isDetailsOpen,
  cellStyles,
  focusCell,
  registerCell,
  activateFocusedCell,
  setDetailsCell,
  getDetailsBoundary,
  detailsContainerRef,
  announce,
  announceCellContentEntered,
  contentEntryHintId,
  detailsEntryHintId,
  activationHintId,
}: DataGridCellProps<TRow>): React.ReactElement => {
  const stableAddress = useMemo(() => ({ rowId, columnId }), [columnId, rowId]);
  const cellRef = useRef<HTMLDivElement | null>(null);
  const detailsPanelRef = useRef<HTMLElement | null>(null);
  // Removing the cell with focus in its details loses that focus, so the details count as the cell's.
  const registerCellElement = useCallback(
    (element: HTMLDivElement | null) => {
      cellRef.current = element;
      registerCell(stableAddress, element, detailsPanelRef.current);
    },
    [registerCell, stableAddress]
  );
  const [hasContentTabStops, setHasContentTabStops] = useState(false);
  const [cellFocus, setCellFocus] = useState<CellFocus>('outside');
  const [isHovered, setIsHovered] = useState(false);
  // Focus on the cell or inside its content, such as a clicked link, makes it the active cell. Focus
  // on the cell itself checks for tab stops, so the cell can describe how to enter its content.
  const onFocus = useCallback(
    (event: FocusEvent<HTMLDivElement>) => {
      activateFocusedCell(stableAddress);
      const isCellFocused = event.target === event.currentTarget;
      if (isCellFocused) {
        setHasContentTabStops(tabbable(event.currentTarget).length > 0);
      }
      setCellFocus(isCellFocused ? 'cell' : 'content');
    },
    [activateFocusedCell, stableAddress]
  );
  // The details are portalled, so focus moving into them does not leave the cell.
  const onBlur = useCallback(({ relatedTarget }: FocusEvent<HTMLDivElement>) => {
    if (
      relatedTarget instanceof Node &&
      (cellRef.current?.contains(relatedTarget) || detailsPanelRef.current?.contains(relatedTarget))
    ) {
      return;
    }
    setCellFocus('outside');
  }, []);

  const cellContext = useMemo(
    () => ({ row, ...stableAddress, displayIndex }),
    [displayIndex, row, stableAddress]
  );

  // Actions are looked up only for the cells that show them: the hovered and focused cells, and
  // the cell whose details are open.
  const mayShowActions = mayShowDataGridCellActions(column);
  const hasDetails = hasDataGridCellDetails(column);
  const activate = getDataGridCellActivation(column);
  const showsActions = mayShowActions && (isHovered || cellFocus !== 'outside' || isDetailsOpen);
  const actions = useMemo(
    () => (showsActions ? getDataGridCellActions(column, cellContext, value) : NO_CELL_ACTIONS),
    [cellContext, column, showsActions, value]
  );
  // The details show every action, and the tab only the column's first few, if it limits them.
  const tabActions = useMemo(() => getDataGridCellTabActions(column, actions), [actions, column]);
  const hasActionControls = showsActions && (actions.length > 0 || hasDetails);
  const onMouseEnter = useCallback(() => setIsHovered(true), []);
  const onMouseLeave = useCallback(() => setIsHovered(false), []);
  // A press that moves focus into the cell scrolls its actions tab into view once the click ends, by
  // as little as the tab needs.
  const actionsContainerRef = useRef<HTMLDivElement>(null);
  const pressFocusesCellRef = useRef(false);
  const onPointerDown = useCallback(() => {
    pressFocusesCellRef.current = cellFocus === 'outside';
  }, [cellFocus]);
  const onClick = useCallback(() => {
    const { current: actionsContainer } = actionsContainerRef;
    if (pressFocusesCellRef.current && actionsContainer && !hasExplicitTextSelection()) {
      scrollElementIntoView(actionsContainer);
    }
    pressFocusesCellRef.current = false;
  }, []);

  const returnFocusToCell = useCallback(() => {
    void focusCell(stableAddress);
  }, [focusCell, stableAddress]);
  // Removing the focused action, or the whole tab with it, leaves focus on the document body,
  // outside the grid. This runs in the commit that removes it, before the blur that Chromium fires
  // for the removal updates the focus state.
  useLayoutEffect(() => {
    if (cellFocus === 'content' && document.activeElement === document.body) {
      returnFocusToCell();
    }
  }, [actions, cellFocus, returnFocusToCell]);
  const focusOnCloseRef = useRef<DataGridDetailsCloseFocus>('none');
  const openDetails = useCallback(
    () => setDetailsCell(stableAddress),
    [setDetailsCell, stableAddress]
  );
  // Removing the details with focus in them fires no blur event, so closing them sets where focus
  // goes: back to the cell, or, after a pointer down outside the cell, wherever that put it.
  const closeDetails = useCallback(
    (focus: DataGridDetailsCloseFocus) => {
      focusOnCloseRef.current = focus;
      setCellFocus(focus === 'none' ? 'outside' : 'cell');
      setDetailsCell(null);
    },
    [setDetailsCell]
  );
  const closeDetailsAndRestoreFocus = useCallback(() => {
    // A renderer can retain this callback after another cell has opened its details.
    if (detailsPanelRef.current) {
      closeDetails('cell');
    }
  }, [closeDetails]);
  // Focus returns to the cell once the details' focus lock is gone. The cell's row stays rendered
  // while it is active, so focusing it scrolls it into view, unless it is to stay where it is.
  useLayoutEffect(() => {
    if (isDetailsOpen) {
      return;
    }
    const { current: focus } = focusOnCloseRef;
    focusOnCloseRef.current = 'none';
    if (focus === 'cell') {
      returnFocusToCell();
    } else if (focus === 'cellInPlace') {
      cellRef.current?.focus({ preventScroll: true });
    }
  }, [isDetailsOpen, returnFocusToCell]);

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.target !== event.currentTarget) {
        handleDataGridCellContentKeyDown(event, returnFocusToCell);
        return;
      }

      if (event.key === keys.ENTER && hasDetails) {
        event.preventDefault();
        openDetails();
        return;
      }
      // Enter or Space activates the cell, as it would press a button. Focus stays on the cell, so the
      // result is announced.
      if (activate && (event.key === keys.ENTER || event.key === keys.SPACE)) {
        event.preventDefault();
        announce(activate(cellContext));
        return;
      }

      handleDataGridCellKeyDown(event, {
        address: stableAddress,
        rowIds,
        columnIds,
        focusCell,
        onContentEntered: announceCellContentEntered,
      });
    },
    [
      activate,
      announce,
      announceCellContentEntered,
      cellContext,
      columnIds,
      focusCell,
      hasDetails,
      openDetails,
      returnFocusToCell,
      rowIds,
      stableAddress,
    ]
  );

  const renderContext = {
    ...cellContext,
    isExpanded: isDetailsOpen,
    closePopover: closeDetailsAndRestoreFocus,
  };
  const content = renderDataGridCell(column, renderContext, value);
  const contentId = useId();
  // Describes what Enter does: activate the cell, open its details, or move into its content and
  // actions.
  let enterHintId: string | undefined;
  if (activate) {
    enterHintId = activationHintId;
  } else if (hasDetails) {
    enterHintId = detailsEntryHintId;
  } else if (hasContentTabStops || hasActionControls) {
    enterHintId = contentEntryHintId;
  }
  const { start: copyStart, end: copyEnd } = getDataGridCopyMarkers(
    column,
    columnIndex,
    columnIds.length
  );

  return (
    <div
      ref={registerCellElement}
      role={isDataGridRowHeaderColumn(column) ? 'rowheader' : 'gridcell'}
      tabIndex={isActive ? 0 : -1}
      aria-colindex={columnIndex + 1}
      // An actions tab is part of the cell, so a cell that may show one is named from its content
      // alone.
      aria-labelledby={mayShowActions ? contentId : undefined}
      aria-describedby={enterHintId}
      css={cellStyles}
      onFocus={onFocus}
      onBlur={onBlur}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onClick={onClick}
      onMouseEnter={mayShowActions ? onMouseEnter : undefined}
      onMouseLeave={mayShowActions ? onMouseLeave : undefined}
    >
      {copyStart}
      {mayShowActions ? <div id={contentId}>{content}</div> : content}
      {hasActionControls && (
        <DataGridCellActions
          actions={tabActions}
          hasDetails={hasDetails}
          isHoverOnly={cellFocus === 'outside' && !isDetailsOpen}
          isDetailsOpen={isDetailsOpen}
          cellRef={cellRef}
          containerRef={actionsContainerRef}
          onOpenDetails={openDetails}
          onCloseDetails={closeDetailsAndRestoreFocus}
          onReturnFocusToCell={returnFocusToCell}
          getBoundary={getDetailsBoundary}
        />
      )}
      {copyEnd}
      {isDetailsOpen && (
        <DataGridCellDetails
          cellRef={cellRef}
          containerRef={detailsContainerRef}
          panelRef={detailsPanelRef}
          actions={actions}
          getBoundary={getDetailsBoundary}
          onClose={closeDetails}
        >
          {renderDataGridCellDetails(column, renderContext, value)}
        </DataGridCellDetails>
      )}
    </div>
  );
};

// React's memo types drop a generic component's type parameters, which a plain function type keeps.
const memoGeneric = <TProps extends object>(
  component: (props: TProps) => ReactNode
): ((props: TProps) => ReactNode) => memo<TProps>(component);

export const DataGridCell = memoGeneric(DataGridCellComponent);
