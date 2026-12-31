/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the "Elastic License
 * 2.0", the "GNU Affero General Public License v3.0 only", and the "Server Side
 * Public License v 1"; you may not use this file except in compliance with, at
 * your election, the "Elastic License 2.0", the "GNU Affero General Public
 * License v3.0 only", or the "Server Side Public License, v 1".
 */

import { i18n } from '@kbn/i18n';

import type { DataGridHeaderAction, DataGridValueType } from './data_grid_column';

type DataGridSortDirection = 'asc' | 'desc';

/** A column the rows are sorted by. */
export interface DataGridSortColumn {
  readonly columnId: string;
  readonly direction: DataGridSortDirection;
}

/** Sorting the consumer applies to the rows. The grid shows it and offers it in the headers. */
export interface DataGridSorting {
  /** The columns the rows are sorted by, most significant first. */
  readonly columns: readonly DataGridSortColumn[];
  /** Called once with the next sort when a user sorts from a header. */
  readonly onSort: (columns: readonly DataGridSortColumn[]) => void;
}

const SORT_DIRECTIONS: readonly DataGridSortDirection[] = ['asc', 'desc'];

// Sorting a column in its current direction removes it from the sort, in its
// other direction replaces it in place, and otherwise appends it. Every other column keeps its
// place, whether the grid renders it or not.
const getNextSort = (
  columns: readonly DataGridSortColumn[],
  columnId: string,
  direction: DataGridSortDirection
): DataGridSortColumn[] => {
  const index = columns.findIndex((column) => column.columnId === columnId);
  if (index < 0) {
    return [...columns, { columnId, direction }];
  }
  if (columns[index].direction === direction) {
    return columns.filter((_, columnIndex) => columnIndex !== index);
  }
  return columns.map((column, columnIndex) =>
    columnIndex === index ? { columnId, direction } : column
  );
};

const getDirectionName = (
  valueType: DataGridValueType,
  direction: DataGridSortDirection
): string => {
  const ascending = direction === 'asc';
  switch (valueType) {
    case 'number':
      return ascending
        ? i18n.translate('discoverDataGrid.sorting.numberAscending', { defaultMessage: 'Low-High' })
        : i18n.translate('discoverDataGrid.sorting.numberDescending', {
            defaultMessage: 'High-Low',
          });
    case 'date':
      return ascending
        ? i18n.translate('discoverDataGrid.sorting.dateAscending', { defaultMessage: 'Old-New' })
        : i18n.translate('discoverDataGrid.sorting.dateDescending', { defaultMessage: 'New-Old' });
    case 'boolean':
      return ascending
        ? i18n.translate('discoverDataGrid.sorting.booleanAscending', {
            defaultMessage: 'False-True',
          })
        : i18n.translate('discoverDataGrid.sorting.booleanDescending', {
            defaultMessage: 'True-False',
          });
    case 'text':
      return ascending
        ? i18n.translate('discoverDataGrid.sorting.textAscending', { defaultMessage: 'A-Z' })
        : i18n.translate('discoverDataGrid.sorting.textDescending', { defaultMessage: 'Z-A' });
  }
};

/**
 * The sort commands that start a data column's header menu, one per direction,
 * which unsorts the column when it is already sorted that way.
 */
export const getDataGridSortActions = (
  { columns, onSort }: DataGridSorting,
  columnId: string,
  { valueType, sortable }: { readonly valueType: DataGridValueType; readonly sortable: boolean }
): DataGridHeaderAction[] => {
  const currentDirection = columns.find((column) => column.columnId === columnId)?.direction;
  return SORT_DIRECTIONS.map((direction) => {
    const directionName = getDirectionName(valueType, direction);
    return {
      id: `discoverDataGrid.sort.${direction}`,
      label:
        direction === currentDirection
          ? i18n.translate('discoverDataGrid.sorting.unsort', {
              defaultMessage: 'Unsort {directionName}',
              values: { directionName },
            })
          : i18n.translate('discoverDataGrid.sorting.sort', {
              defaultMessage: 'Sort {directionName}',
              values: { directionName },
            }),
      icon: direction === 'asc' ? 'sortUp' : 'sortDown',
      disabled: !sortable,
      onExecute: () => onSort(getNextSort(columns, columnId, direction)),
    };
  });
};

/**
 * Describes a sort by several columns, which `aria-sort` cannot express.
 */
export const getDataGridSortDescription = (
  columns: readonly DataGridSortColumn[],
  getColumnName: (columnId: string) => string
): string =>
  `${columns
    .map(({ columnId, direction }, index) => {
      const columnName = getColumnName(columnId);
      if (index === 0) {
        return direction === 'asc'
          ? i18n.translate('discoverDataGrid.sorting.firstAscending', {
              defaultMessage: 'Sorted by {columnName}, ascending',
              values: { columnName },
            })
          : i18n.translate('discoverDataGrid.sorting.firstDescending', {
              defaultMessage: 'Sorted by {columnName}, descending',
              values: { columnName },
            });
      }
      return direction === 'asc'
        ? i18n.translate('discoverDataGrid.sorting.nextAscending', {
            defaultMessage: ', then sorted by {columnName}, ascending',
            values: { columnName },
          })
        : i18n.translate('discoverDataGrid.sorting.nextDescending', {
            defaultMessage: ', then sorted by {columnName}, descending',
            values: { columnName },
          });
    })
    .join('')}.`;
