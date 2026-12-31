/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the "Elastic License
 * 2.0", the "GNU Affero General Public License v3.0 only", and the "Server Side
 * Public License v 1"; you may not use this file except in compliance with, at
 * your election, the "Elastic License 2.0", the "GNU Affero General Public
 * License v3.0 only", or the "Server Side Public License, v 1".
 */

import type { ReactNode } from 'react';
import type { IconType } from '@elastic/eui';
import { tabularCopyMarkers } from '@elastic/eui';

import type { ResolvedDataGridColumnSizing } from './data_grid_column_sizing';
import { resolveDataGridColumnSizing } from './data_grid_column_sizing';

/** A control cell's context: the row it acts on. Control columns have no value. */
export interface DataGridControlCellContext<TRow extends object> {
  row: TRow;
  rowId: string;
  columnId: string;
  displayIndex: number;
}

export interface DataGridCellContext<
  TRow extends object,
  TValue,
> extends DataGridControlCellContext<TRow> {
  value: TValue;
}

export interface DataGridCellRenderContext<TRow extends object, TValue> extends DataGridCellContext<
  TRow,
  TValue
> {
  /** True while this cell's details are open, including in the inline renderer. */
  readonly isExpanded: boolean;
  /** Close this cell's details and return focus to the cell. Does nothing if they are closed. */
  readonly closePopover: () => void;
}

/** How a column's width is computed. All widths are CSS pixels, and all numbers finite and non-negative. */
export interface DataGridColumnSizing {
  /** Lower bound for the computed width. Defaults to 100, or to `defaultWidth` or `maxWidth` when smaller. */
  readonly minWidth?: number;
  /** Upper bound for the computed width. Defaults to no bound. */
  readonly maxWidth?: number;
  /** Width before the remaining space is shared. Defaults to 0. */
  readonly defaultWidth?: number;
  /** Share of the remaining space, relative to the other columns. 0 keeps `defaultWidth`. Defaults to 1. */
  readonly grow?: number;
  /** Whether a pointer can resize the column from its header. Defaults to true. */
  readonly resizable?: boolean;
}

/** An operation on one cell. */
export interface DataGridCellAction {
  /** Unique among the cell's actions. Keeps focus on the action when its label or icon changes. */
  readonly id: string;
  /** Plain text: the button's accessible name and tooltip, and its text in the cell details. */
  readonly label: string;
  /** Drawn by the grid, at its own size and colour, in its action buttons. */
  readonly icon: IconType;
  /** The test subject of the action's buttons, in the tab and in the cell details. */
  readonly 'data-test-subj'?: string;
  readonly onExecute: () => void;
}

/** A command in a column header's menu. */
export interface DataGridHeaderAction {
  /** Unique among the column's header actions. Keeps focus on the item when its label changes. */
  readonly id: string;
  /** Plain text: the item's text and accessible name. */
  readonly label: string;
  readonly icon: IconType;
  /** Shows the command but prevents it from running, as for Move left on the first column. */
  readonly disabled?: boolean;
  /** Plain text the grid announces politely after the command runs, for a result focus cannot convey. */
  readonly announcement?: string;
  readonly 'data-test-subj'?: string;
  readonly onExecute: () => void;
}

/** The type of values a column holds. */
export type DataGridValueType = 'text' | 'number' | 'date' | 'boolean';

export interface DataGridColumnOptions<TRow extends object, TValue> {
  id: string;
  header: ReactNode;
  ariaLabel?: string;
  sizing?: DataGridColumnSizing;
  /**
   * Renders the column's cells as row headers, which screen readers announce as their row's context,
   * such as for the row's controls. Set it on the column that identifies the rows, if there is one.
   */
  rowHeader?: boolean;
  getValue: (row: TRow) => TValue;
  getTextValue: (context: DataGridCellContext<TRow, TValue>) => string;
  renderCell: (context: DataGridCellRenderContext<TRow, TValue>) => ReactNode;
  /** The actions available for a cell, in display order. Called only for cells that show their actions. */
  getActions?: (context: DataGridCellContext<TRow, TValue>) => readonly DataGridCellAction[];
  /**
   * How many of a cell's first actions its actions tab shows, before Expand. A positive whole number.
   * The details show every action. Defaults to every action, which a column without `renderDetails`
   * always shows, whatever the count, since it has no details to show the others in.
   */
  visibleActions?: number;
  /** The content of a cell's details. A column without it has no Expand action. */
  renderDetails?: (context: DataGridCellRenderContext<TRow, TValue>) => ReactNode;
  /** Whether a user can sort by the column when the grid has `sorting`. Defaults to true. */
  sortable?: boolean;
  /**
   * The type of values the column holds, which names its sort directions and aligns numbers to the
   * end. Defaults to 'text'.
   */
  valueType?: DataGridValueType;
  /**
   * Commands in the column header's menu, in display order, after the grid's sort commands. A
   * header without any has no menu.
   */
  headerActions?: readonly DataGridHeaderAction[];
}

/**
 * A column of row-level controls, such as a pin button, for the grid's `leadingControlColumns`. It
 * has no value, copies nothing, has no actions, details or header menu, and keeps its width.
 */
export interface DataGridControlColumn<TRow extends object> {
  readonly id: string;
  /** Plain text: the header's accessible name, rendered as visually hidden text. */
  readonly ariaLabel: string;
  /**
   * The header's content, which may be interactive, such as a checkbox that selects every row.
   * Assistive technology reads it after `ariaLabel`, so hide decorative content from it.
   */
  readonly header?: ReactNode;
  /** In CSS pixels. The column never grows, shrinks, or resizes. */
  readonly width: number;
  readonly renderCell: (context: DataGridControlCellContext<TRow>) => ReactNode;
  /**
   * Activates a cell, such as by toggling its row's pin. Enter or Space on the focused cell calls it
   * and keeps focus on the cell, and F2 still moves into the cell's content. Returns plain text that
   * announces the result, which focus cannot convey.
   */
  readonly onActivate?: (context: DataGridControlCellContext<TRow>) => string;
  /**
   * Activates the header, such as by selecting every row. Enter or Space on the focused header calls
   * it and keeps focus on the header, and F2 still moves into the header's content. Returns plain
   * text that announces the result, which focus cannot convey.
   */
  readonly onHeaderActivate?: () => string;
}

// A cell's context without its value, which the grid passes on its own.
type InternalDataGridCellContext<TRow extends object> = DataGridControlCellContext<TRow>;
type InternalDataGridCellRenderContext<TRow extends object> = Omit<
  DataGridCellRenderContext<TRow, unknown>,
  'value'
>;

interface InternalDataGridColumn<TRow extends object> {
  isControl: boolean;
  isRowHeader: boolean;
  sizing: ResolvedDataGridColumnSizing;
  getValue: (row: TRow) => unknown;
  getTextValue?: (context: InternalDataGridCellContext<TRow>, value: unknown) => string;
  renderCell: (context: InternalDataGridCellRenderContext<TRow>, value: unknown) => ReactNode;
  getActions?: (
    context: InternalDataGridCellContext<TRow>,
    value: unknown
  ) => readonly DataGridCellAction[];
  visibleActions?: number;
  renderDetails?: (context: InternalDataGridCellRenderContext<TRow>, value: unknown) => ReactNode;
  activate?: (context: InternalDataGridCellContext<TRow>) => string;
  activateHeader?: () => string;
  /** The type of a data column's values. A control column has none. */
  valueType?: DataGridValueType;
  sortable: boolean;
  headerActions?: readonly DataGridHeaderAction[];
}

const internalColumnDefinition: unique symbol = Symbol('internalColumnDefinition');

export interface DataGridColumn<TRow extends object> {
  readonly id: string;
  readonly header: ReactNode;
  readonly ariaLabel?: string;
  readonly [internalColumnDefinition]: InternalDataGridColumn<TRow>;
}

export interface DataGridColumnHelper<TRow extends object> {
  accessor: <TValue>(options: DataGridColumnOptions<TRow, TValue>) => DataGridColumn<TRow>;
}

const createDataGridColumn = <TRow extends object, TValue>({
  id,
  header,
  ariaLabel,
  sizing,
  rowHeader = false,
  getValue,
  getTextValue,
  renderCell,
  getActions,
  visibleActions,
  renderDetails,
  sortable = true,
  valueType = 'text',
  headerActions,
}: DataGridColumnOptions<TRow, TValue>): DataGridColumn<TRow> => {
  const withValue = <TContext extends InternalDataGridCellContext<TRow>>(
    context: TContext,
    value: unknown
  ) => ({
    ...context,
    // These callbacks and the accessor are paired by this factory before TValue is erased.
    value: value as TValue,
  });

  return {
    id,
    header,
    ariaLabel,
    [internalColumnDefinition]: {
      isControl: false,
      isRowHeader: rowHeader,
      sizing: resolveDataGridColumnSizing(id, sizing),
      getValue,
      getTextValue: (context, value) => getTextValue(withValue(context, value)),
      renderCell: (context, value) => renderCell(withValue(context, value)),
      getActions: getActions && ((context, value) => getActions(withValue(context, value))),
      visibleActions,
      renderDetails:
        renderDetails && ((context, value) => renderDetails(withValue(context, value))),
      valueType,
      sortable,
      headerActions,
    },
  };
};

export const createDataGridColumnHelper = <TRow extends object>(): DataGridColumnHelper<TRow> => ({
  accessor: createDataGridColumn,
});

/** Makes a grid column of a control column */
export const createDataGridControlColumn = <TRow extends object>({
  id,
  ariaLabel,
  header,
  width,
  renderCell,
  onActivate,
  onHeaderActivate,
}: DataGridControlColumn<TRow>): DataGridColumn<TRow> => {
  if (ariaLabel.trim().length === 0) {
    throw new Error(`Data grid control column "${id}" requires a non-empty accessible name.`);
  }

  return {
    id,
    header,
    ariaLabel,
    [internalColumnDefinition]: {
      isControl: true,
      isRowHeader: false,
      sizing: resolveDataGridColumnSizing(id, {
        minWidth: width,
        maxWidth: width,
        defaultWidth: width,
        grow: 0,
        resizable: false,
      }),
      getValue: () => undefined,
      renderCell,
      activate: onActivate,
      activateHeader: onHeaderActivate,
      sortable: false,
    },
  };
};

export const getDataGridColumnSizing = <TRow extends object>(
  column: DataGridColumn<TRow>
): ResolvedDataGridColumnSizing => column[internalColumnDefinition].sizing;

export const getDataGridColumnValue = <TRow extends object>(
  column: DataGridColumn<TRow>,
  row: TRow
): unknown => column[internalColumnDefinition].getValue(row);

/** The text that copying the cell puts on the clipboard. */
export const getDataGridCellTextValue = <TRow extends object>(
  column: DataGridColumn<TRow>,
  context: InternalDataGridCellContext<TRow>,
  value: unknown
): string | undefined => column[internalColumnDefinition].getTextValue?.(context, value);

/** Whether the column holds row-level controls, from the grid's `leadingControlColumns`. */
export const isDataGridControlColumn = <TRow extends object>(
  column: DataGridColumn<TRow>
): boolean => column[internalColumnDefinition].isControl;

/**
 * The hidden markers around a cell or header that leave a control column out of copied text, and end
 * any other with the tab or newline that separates it from the next.
 */
export const getDataGridCopyMarkers = <TRow extends object>(
  column: DataGridColumn<TRow>,
  columnIndex: number,
  columnCount: number
): { readonly start: ReactNode; readonly end: ReactNode } => {
  if (isDataGridControlColumn(column)) {
    return {
      start: tabularCopyMarkers.hiddenNoCopyBoundary,
      end: tabularCopyMarkers.hiddenNoCopyBoundary,
    };
  }
  return {
    start: null,
    end:
      columnIndex === columnCount - 1
        ? tabularCopyMarkers.hiddenNewline
        : tabularCopyMarkers.hiddenTab,
  };
};

/** Whether the column's cells are row headers. */
export const isDataGridRowHeaderColumn = <TRow extends object>(
  column: DataGridColumn<TRow>
): boolean => column[internalColumnDefinition].isRowHeader;

/** What Enter and Space do on the column's cells, if anything, in place of entering them. */
export const getDataGridCellActivation = <TRow extends object>(
  column: DataGridColumn<TRow>
): ((context: InternalDataGridCellContext<TRow>) => string) | undefined =>
  column[internalColumnDefinition].activate;

/** What Enter and Space do on the column's header, if anything, in place of entering it. */
export const getDataGridHeaderActivation = <TRow extends object>(
  column: DataGridColumn<TRow>
): (() => string) | undefined => column[internalColumnDefinition].activateHeader;

export const renderDataGridCell = <TRow extends object>(
  column: DataGridColumn<TRow>,
  context: InternalDataGridCellRenderContext<TRow>,
  value: unknown
): ReactNode => column[internalColumnDefinition].renderCell(context, value);

export const NO_CELL_ACTIONS: readonly DataGridCellAction[] = [];

export const getDataGridCellActions = <TRow extends object>(
  column: DataGridColumn<TRow>,
  context: InternalDataGridCellContext<TRow>,
  value: unknown
): readonly DataGridCellAction[] =>
  column[internalColumnDefinition].getActions?.(context, value) ?? NO_CELL_ACTIONS;

export const hasDataGridCellDetails = <TRow extends object>(
  column: DataGridColumn<TRow>
): boolean => column[internalColumnDefinition].renderDetails !== undefined;

/** The actions that a cell's actions tab shows: all of them, or its column's first few when it has details. */
export const getDataGridCellTabActions = <TRow extends object>(
  column: DataGridColumn<TRow>,
  actions: readonly DataGridCellAction[]
): readonly DataGridCellAction[] => {
  const { visibleActions } = column[internalColumnDefinition];
  return visibleActions === undefined || !hasDataGridCellDetails(column)
    ? actions
    : actions.slice(0, visibleActions);
};

/** Whether the column's cells may show actions, an Expand action, or both. */
export const mayShowDataGridCellActions = <TRow extends object>(
  column: DataGridColumn<TRow>
): boolean =>
  column[internalColumnDefinition].getActions !== undefined || hasDataGridCellDetails(column);

/** Plain text that names the column: its `ariaLabel`, else its text header, else its ID. */
export const getDataGridColumnName = <TRow extends object>({
  ariaLabel,
  header,
  id,
}: DataGridColumn<TRow>): string => ariaLabel ?? (typeof header === 'string' ? header : id);

/** The type of the column's values, if it is a data column. */
export const getDataGridColumnValueType = <TRow extends object>(
  column: DataGridColumn<TRow>
): DataGridValueType | undefined => column[internalColumnDefinition].valueType;

/** Whether users can sort by the column when the grid has `sorting`. */
export const isDataGridColumnSortable = <TRow extends object>(
  column: DataGridColumn<TRow>
): boolean => column[internalColumnDefinition].sortable;

export const getDataGridHeaderActions = <TRow extends object>(
  column: DataGridColumn<TRow>
): readonly DataGridHeaderAction[] => column[internalColumnDefinition].headerActions ?? [];

export const renderDataGridCellDetails = <TRow extends object>(
  column: DataGridColumn<TRow>,
  context: InternalDataGridCellRenderContext<TRow>,
  value: unknown
): ReactNode => column[internalColumnDefinition].renderDetails?.(context, value);
