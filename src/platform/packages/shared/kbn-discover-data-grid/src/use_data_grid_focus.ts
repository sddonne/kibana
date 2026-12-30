/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the "Elastic License
 * 2.0", the "GNU Affero General Public License v3.0 only", and the "Server Side
 * Public License v 1"; you may not use this file except in compliance with, at
 * your election, the "Elastic License 2.0", the "GNU Affero General Public
 * License v3.0 only", or the "Server Side Public License, v 1".
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';

import type {
  DataGridApi,
  DataGridCellAddress,
  DataGridCommandFailureReason,
  DataGridCommandResult,
} from './data_grid_api';
import {
  HEADER_ROW_ID,
  areDataGridCellAddressesEqual,
  getFirstDataGridCell,
  isDataGridHeaderAddress,
  reconcileDataGridActiveCell,
} from './data_grid_navigation';

interface PendingFocusCommand {
  readonly address: DataGridCellAddress;
  readonly generation: number;
  readonly resolve: (result: DataGridCommandResult) => void;
}

interface UseDataGridFocusOptions {
  /** The header row's ID, while the header is shown, then the body rows' IDs. */
  readonly rowIds: readonly string[];
  readonly columnIds: readonly string[];
  readonly gridRef: RefObject<HTMLDivElement>;
  readonly scrollToRow: (rowId: string) => boolean;
  readonly getFirstRowIdInView: () => string | undefined;
  readonly onCommandFailure: (reason: DataGridCommandFailureReason) => void;
  readonly onRowsBecameEmpty: () => void;
}

interface UseDataGridFocusResult {
  readonly activeCell: DataGridCellAddress | null;
  readonly getFocusedCell: () => DataGridCellAddress | null;
  readonly hasEntered: boolean;
  readonly api: DataGridApi;
  readonly focusCell: DataGridApi['focusCell'];
  readonly enterGrid: () => void;
  readonly registerCell: (
    address: DataGridCellAddress,
    element: HTMLDivElement | null,
    ownedOverlay?: HTMLElement | null
  ) => void;
  readonly activateFocusedCell: (address: DataGridCellAddress) => void;
}

const completedResult: DataGridCommandResult = { status: 'completed' };

const getAddressedElement = <TElement extends HTMLElement>(
  elements: Map<string, Map<string, TElement>>,
  address: DataGridCellAddress
): TElement | undefined => elements.get(address.rowId)?.get(address.columnId);

const setAddressedElement = <TElement extends HTMLElement>(
  elements: Map<string, Map<string, TElement>>,
  address: DataGridCellAddress,
  element: TElement | null
): TElement | undefined => {
  const rowElements = elements.get(address.rowId);
  const previousElement = rowElements?.get(address.columnId);

  if (element) {
    const nextRowElements = rowElements ?? new Map<string, TElement>();
    nextRowElements.set(address.columnId, element);
    elements.set(address.rowId, nextRowElements);
  } else if (rowElements) {
    rowElements.delete(address.columnId);
    if (rowElements.size === 0) {
      elements.delete(address.rowId);
    }
  }

  return previousElement;
};

const elementOwnsFocus = (element: HTMLElement | null | undefined): boolean =>
  Boolean(
    element && (document.activeElement === element || element.contains(document.activeElement))
  );

/** Scrolls the element into view, by as little as it needs, in every scroll box that cuts it off. */
export const scrollElementIntoView = (element: HTMLElement): void => {
  if (typeof element.scrollIntoView === 'function') {
    element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
};

// The header row sticks to the top of the grid, where scrolling a header into view would also scroll
// the rows below the grid's scroll padding, in Chromium and WebKit. So a header scrolls only along the
// row, by as little as it needs.
const scrollHeaderIntoView = (header: HTMLElement, grid: HTMLElement): void => {
  const { left, right } = header.getBoundingClientRect();
  const viewStart = grid.getBoundingClientRect().left + grid.clientLeft;
  const viewEnd = viewStart + grid.clientWidth;
  if (left < viewStart) {
    grid.scrollLeft -= viewStart - left;
  } else if (right > viewEnd) {
    grid.scrollLeft += Math.min(right - viewEnd, left - viewStart);
  }
};

const hasBodyRows = (rowIds: readonly string[]): boolean =>
  rowIds.some((rowId) => rowId !== HEADER_ROW_ID);

/** Whether text is selected on the page, which the grid's copy and its clicks leave alone. */
export const hasExplicitTextSelection = (): boolean => {
  const selection = window.getSelection();
  return Boolean(selection && !selection.isCollapsed && selection.toString().length > 0);
};

const areIdListsEqual = (first: readonly string[], second: readonly string[]): boolean =>
  first.length === second.length && first.every((id, index) => id === second[index]);

export const useDataGridFocus = ({
  rowIds,
  columnIds,
  gridRef,
  scrollToRow,
  getFirstRowIdInView,
  onCommandFailure,
  onRowsBecameEmpty,
}: UseDataGridFocusOptions): UseDataGridFocusResult => {
  const currentModel = useMemo(() => ({ rowIds, columnIds }), [columnIds, rowIds]);
  const previousModelRef = useRef(currentModel);
  const modelRef = useRef(currentModel);
  modelRef.current = currentModel;

  // Tracks the logical active cell and initializes it to the first available cell.
  const [activeCell, setActiveCell] = useState<DataGridCellAddress | null>(() =>
    getFirstDataGridCell(currentModel)
  );
  const activeCellRef = useRef(activeCell);
  activeCellRef.current = activeCell;

  // Until the user or a command first moves focus into the grid, the first cell only holds the
  // composite tab stop: the grid does not retain its row, and the first entry focuses the first
  // header, or without a visible header the first row in view, instead.
  const [hasEntered, setHasEntered] = useState(false);

  // Maps logical cell addresses to the DOM elements that are currently mounted.
  const cellElementsRef = useRef(new Map<string, Map<string, HTMLDivElement>>());

  // Tracks a valid focus target whose DOM element has not mounted yet.
  const pendingFocusRef = useRef<PendingFocusCommand | null>(null);

  // Identifies the latest focus request so stale mounts cannot complete older work.
  const focusRequestGenerationRef = useRef(0);

  // Records which request still has permission to move browser focus.
  const focusOwnershipRef = useRef<number | null>(null);

  // Remembers an active cell whose focused DOM element, or focused overlay such as its details, was
  // removed with its row or column. The grid keeps the active row rendered, so virtualization never
  // removes it.
  const lostOwnedFocusRef = useRef<DataGridCellAddress | null>(null);

  // Keeps stable callbacks connected to the latest virtualizer and announcement handlers.
  const scrollToRowRef = useRef(scrollToRow);
  scrollToRowRef.current = scrollToRow;
  const onCommandFailureRef = useRef(onCommandFailure);
  onCommandFailureRef.current = onCommandFailure;
  const onRowsBecameEmptyRef = useRef(onRowsBecameEmpty);
  onRowsBecameEmptyRef.current = onRowsBecameEmpty;

  // Cancels pending focus work and invalidates its permission to move focus.
  const cancelPendingFocus = useCallback((reason: 'superseded' | 'grid_unmounted') => {
    focusRequestGenerationRef.current += 1;
    focusOwnershipRef.current = null;
    const pendingFocus = pendingFocusRef.current;
    if (!pendingFocus) {
      return;
    }

    pendingFocusRef.current = null;
    pendingFocus.resolve({ status: 'cancelled', reason });
  }, []);

  // Fails pending focus work and reports the reason to the consumer.
  const failPendingFocus = useCallback((reason: DataGridCommandFailureReason) => {
    const pendingFocus = pendingFocusRef.current;
    if (!pendingFocus) {
      return;
    }

    pendingFocusRef.current = null;
    focusOwnershipRef.current = null;
    pendingFocus.resolve({ status: 'failed', reason });
    onCommandFailureRef.current(reason);
  }, []);

  // Validates a logical address, returning why it cannot be focused, if it cannot.
  const resolveAddress = useCallback(
    (address: DataGridCellAddress): DataGridCommandFailureReason | undefined => {
      const { rowIds: currentRowIds, columnIds: currentColumnIds } = modelRef.current;
      if (!currentRowIds.includes(address.rowId)) {
        return 'row_not_found';
      }
      if (!currentColumnIds.includes(address.columnId)) {
        return 'column_not_found';
      }
    },
    []
  );

  // Commits and focuses a mounted cell after bringing it into view.
  const commitFocusedCell = useCallback(
    (address: DataGridCellAddress, element: HTMLDivElement): void => {
      activeCellRef.current = address;
      setActiveCell(address);
      setHasEntered(true);
      lostOwnedFocusRef.current = null;
      focusOwnershipRef.current = null;
      const grid = gridRef.current;
      if (isDataGridHeaderAddress(address) && grid) {
        scrollHeaderIntoView(element, grid);
      } else {
        scrollElementIntoView(element);
      }
      element.focus({ preventScroll: true });
    },
    [gridRef]
  );

  // Runs a cancellable focus transaction, waiting for the target cell to mount when needed.
  const focusCell = useCallback<DataGridApi['focusCell']>(
    (address) => {
      cancelPendingFocus('superseded');
      const failure = resolveAddress(address);
      if (failure) {
        onCommandFailureRef.current(failure);
        return Promise.resolve({ status: 'failed', reason: failure });
      }

      const generation = focusRequestGenerationRef.current;
      focusOwnershipRef.current = generation;
      const cellElement = getAddressedElement(cellElementsRef.current, address);
      if (cellElement) {
        if (!scrollToRowRef.current(address.rowId)) {
          focusOwnershipRef.current = null;
          onCommandFailureRef.current('scroll_failed');
          return Promise.resolve({ status: 'failed', reason: 'scroll_failed' });
        }
        commitFocusedCell(address, cellElement);
        return Promise.resolve(completedResult);
      }

      const result = new Promise<DataGridCommandResult>((resolve) => {
        pendingFocusRef.current = { address, generation, resolve };
      });
      if (!scrollToRowRef.current(address.rowId)) {
        failPendingFocus('scroll_failed');
      }
      return result;
    },
    [cancelPendingFocus, commitFocusedCell, failPendingFocus, resolveAddress]
  );

  // Scrolls to a logical cell without changing the active cell or DOM focus.
  const scrollToCell = useCallback<DataGridApi['scrollToCell']>(
    (address) => {
      cancelPendingFocus('superseded');
      const failure = resolveAddress(address);
      if (failure) {
        onCommandFailureRef.current(failure);
        return Promise.resolve({ status: 'failed', reason: failure });
      }

      if (!scrollToRowRef.current(address.rowId)) {
        onCommandFailureRef.current('scroll_failed');
        return Promise.resolve({ status: 'failed', reason: 'scroll_failed' });
      }
      return Promise.resolve(completedResult);
    },
    [cancelPendingFocus, resolveAddress]
  );

  // Tracks mounted cells and completes pending focus when elements appear.
  const registerCell = useCallback(
    (
      address: DataGridCellAddress,
      element: HTMLDivElement | null,
      ownedOverlay?: HTMLElement | null
    ) => {
      const previousElement = setAddressedElement(cellElementsRef.current, address, element);
      if (!element) {
        if (elementOwnsFocus(previousElement) || elementOwnsFocus(ownedOverlay)) {
          lostOwnedFocusRef.current = address;
        }
        return;
      }

      const pendingFocus = pendingFocusRef.current;
      if (
        pendingFocus &&
        pendingFocus.generation === focusRequestGenerationRef.current &&
        pendingFocus.generation === focusOwnershipRef.current &&
        areDataGridCellAddressesEqual(pendingFocus.address, address)
      ) {
        const failure = resolveAddress(address);
        if (failure) {
          failPendingFocus(failure);
          return;
        }
        if (!scrollToRowRef.current(address.rowId)) {
          failPendingFocus('scroll_failed');
          return;
        }
        pendingFocusRef.current = null;
        commitFocusedCell(address, element);
        pendingFocus.resolve(completedResult);
      }
    },
    [commitFocusedCell, failPendingFocus, resolveAddress]
  );

  // A cell with focus is always the active cell, as focusing it makes it active.
  const getFocusedCell = useCallback((): DataGridCellAddress | null => {
    const { current: address } = activeCellRef;
    const element = address && getAddressedElement(cellElementsRef.current, address);
    return element === document.activeElement ? address : null;
  }, []);

  // Makes a directly focused cell active and cancels stale focus work.
  const activateFocusedCell = useCallback(
    (address: DataGridCellAddress) => {
      cancelPendingFocus('superseded');
      activeCellRef.current = address;
      lostOwnedFocusRef.current = null;
      setActiveCell(address);
      setHasEntered(true);
    },
    [cancelPendingFocus]
  );

  // Focus entering the grid goes to the active cell, brought into view. The first entry goes to the
  // first header instead, or, while the header is hidden, to the first cell of the first row in view,
  // without scrolling the rows, and the cell's own focus handler makes it active.
  const enterGrid = useCallback(() => {
    const grid = gridRef.current;
    if (!activeCell) {
      grid?.focus();
      return;
    }
    if (!hasEntered) {
      const rowId = rowIds[0] === HEADER_ROW_ID ? HEADER_ROW_ID : getFirstRowIdInView();
      const [columnId] = columnIds;
      const firstCell =
        rowId !== undefined && columnId !== undefined
          ? getAddressedElement(cellElementsRef.current, { rowId, columnId })
          : undefined;
      if (firstCell) {
        // The first column starts at the grid's inline start, so scrolling there reveals the cell.
        if (grid) {
          grid.scrollLeft = 0;
        }
        firstCell.focus({ preventScroll: true });
        return;
      }
    }
    void focusCell(activeCell);
  }, [activeCell, columnIds, focusCell, getFirstRowIdInView, gridRef, hasEntered, rowIds]);

  // Cancels pending work when the grid no longer owns browser focus.
  const releaseFocusOwnership = useCallback(() => {
    cancelPendingFocus('superseded');
    lostOwnedFocusRef.current = null;
  }, [cancelPendingFocus]);

  // Reconciles active and pending focus with row or column model changes before paint.
  useLayoutEffect(() => {
    const previousModel = previousModelRef.current;
    const previousActiveCell = activeCellRef.current;
    const reconciledActiveCell = reconcileDataGridActiveCell(
      previousActiveCell,
      previousModel,
      currentModel
    );
    const rowOrderChanged = !areIdListsEqual(previousModel.rowIds, rowIds);
    const columnOrderChanged = !areIdListsEqual(previousModel.columnIds, columnIds);
    const logicalOrderChanged = rowOrderChanged || columnOrderChanged;
    previousModelRef.current = currentModel;

    const pendingFocus = pendingFocusRef.current;
    if (pendingFocus) {
      const failure = resolveAddress(pendingFocus.address);
      if (failure) {
        failPendingFocus(failure);
      } else if (rowOrderChanged && !scrollToRowRef.current(pendingFocus.address.rowId)) {
        failPendingFocus('scroll_failed');
      }
    }

    if (areDataGridCellAddressesEqual(previousActiveCell, reconciledActiveCell)) {
      if (
        !pendingFocusRef.current &&
        logicalOrderChanged &&
        lostOwnedFocusRef.current &&
        reconciledActiveCell
      ) {
        lostOwnedFocusRef.current = null;
        void focusCell(reconciledActiveCell);
      }
      return;
    }

    activeCellRef.current = reconciledActiveCell;
    setActiveCell(reconciledActiveCell);
    if (hasBodyRows(previousModel.rowIds) && !hasBodyRows(rowIds)) {
      onRowsBecameEmptyRef.current();
    }

    if (!reconciledActiveCell) {
      if (lostOwnedFocusRef.current) {
        lostOwnedFocusRef.current = null;
        gridRef.current?.focus({ preventScroll: true });
      }
      return;
    }

    if (
      !pendingFocusRef.current &&
      (lostOwnedFocusRef.current || document.activeElement === gridRef.current)
    ) {
      lostOwnedFocusRef.current = null;
      void focusCell(reconciledActiveCell);
    }
  }, [columnIds, currentModel, failPendingFocus, focusCell, gridRef, resolveAddress, rowIds]);

  // Cancels pending focus work when the grid unmounts.
  useEffect(
    () => () => {
      cancelPendingFocus('grid_unmounted');
    },
    [cancelPendingFocus]
  );

  // Releases focus ownership when focus moves outside the grid.
  useEffect(() => {
    const onDocumentFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (target instanceof Node && gridRef.current?.contains(target)) {
        return;
      }
      releaseFocusOwnership();
    };

    document.addEventListener('focusin', onDocumentFocusIn, true);
    return () => document.removeEventListener('focusin', onDocumentFocusIn, true);
  }, [gridRef, releaseFocusOwnership]);

  const api = useMemo<DataGridApi>(() => ({ focusCell, scrollToCell }), [focusCell, scrollToCell]);

  return {
    activeCell,
    getFocusedCell,
    hasEntered,
    api,
    focusCell,
    enterGrid,
    registerCell,
    activateFocusedCell,
  };
};
