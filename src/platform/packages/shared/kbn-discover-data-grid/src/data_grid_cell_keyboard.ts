/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the "Elastic License
 * 2.0", the "GNU Affero General Public License v3.0 only", and the "Server Side
 * Public License v 1"; you may not use this file except in compliance with, at
 * your election, the "Elastic License 2.0", the "GNU Affero General Public
 * License v3.0 only", or the "Server Side Public License, v 1".
 */

import type { KeyboardEvent } from 'react';
import { keys } from '@elastic/eui';
import { tabbable } from 'tabbable';

import type { DataGridCellAddress, DataGridCommandResult } from './data_grid_api';
import { getDataGridNavigationIntent } from './data_grid_navigation';

/** Returns the tab stop after (or before) the one holding the target, wrapping around. */
export const getWrappedTabStop = (
  tabStops: ReadonlyArray<HTMLElement | SVGElement>,
  target: Node,
  backwards: boolean
): HTMLElement | SVGElement => {
  const ownIndex = tabStops.findIndex((tabStop) => tabStop === target);
  const currentIndex =
    ownIndex >= 0 ? ownIndex : tabStops.findLastIndex((tabStop) => tabStop.contains(target));
  const start = currentIndex >= 0 ? currentIndex : backwards ? 0 : -1;
  const step = backwards ? -1 : 1;
  return tabStops[(start + step + tabStops.length) % tabStops.length];
};

// Moves focus from a cell or header, on which the event happened, to its first tab stop, if it has
// one, and returns whether it did.
const enterDataGridCellContent = (event: KeyboardEvent<HTMLElement>): boolean => {
  const [firstTabStop] = tabbable(event.currentTarget);
  if (!firstTabStop) {
    return false;
  }
  event.preventDefault();
  firstTabStop.focus();
  return true;
};

interface DataGridCellKeyDownOptions {
  readonly address: DataGridCellAddress;
  readonly rowIds: readonly string[];
  readonly columnIds: readonly string[];
  readonly focusCell: (address: DataGridCellAddress) => Promise<DataGridCommandResult>;
  readonly onContentEntered: () => void;
}

/**
 * Handles a key pressed on a cell or header itself that its own commands left alone: Enter and F2
 * move into its content, and navigation keys move to another cell.
 */
export const handleDataGridCellKeyDown = (
  event: KeyboardEvent<HTMLElement>,
  { address, rowIds, columnIds, focusCell, onContentEntered }: DataGridCellKeyDownOptions
): void => {
  if (event.key === keys.ENTER || event.key === keys.F2) {
    if (enterDataGridCellContent(event)) {
      onContentEntered();
    }
    return;
  }

  const navigationIntent = getDataGridNavigationIntent(
    { rowIds, columnIds },
    address,
    event.key,
    event.ctrlKey || event.metaKey
  );
  if (!navigationIntent.handled) {
    return;
  }

  event.preventDefault();
  if (navigationIntent.target) {
    void focusCell(navigationIntent.target);
  }
};

/**
 * Handles a key pressed inside the content of a cell or header: Escape and F2 return to it, and Tab
 * wraps among its tab stops. Other keys, and Tab in content without tab stops, are left to the grid
 * and browser.
 */
export const handleDataGridCellContentKeyDown = (
  event: KeyboardEvent<HTMLElement>,
  returnToCell: () => void
): void => {
  const { key, shiftKey, target, currentTarget: cellElement } = event;
  if (event.defaultPrevented || !(target instanceof Node) || !cellElement.contains(target)) {
    return;
  }

  if (key === keys.ESCAPE || key === keys.F2) {
    event.preventDefault();
    event.stopPropagation();
    returnToCell();
    return;
  }
  if (key !== keys.TAB) {
    return;
  }
  const tabStops = tabbable(cellElement);
  if (tabStops.length === 0) {
    return;
  }
  event.preventDefault();
  getWrappedTabStop(tabStops, target, shiftKey).focus();
};
