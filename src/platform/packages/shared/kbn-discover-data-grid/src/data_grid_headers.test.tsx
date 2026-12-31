/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the "Elastic License
 * 2.0", the "GNU Affero General Public License v3.0 only", and the "Server Side
 * Public License v 1"; you may not use this file except in compliance with, at
 * your election, the "Elastic License 2.0", the "GNU Affero General Public
 * License v3.0 only", or the "Server Side Public License, v 1".
 */

import React, { useState } from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { UserEvent } from '@testing-library/user-event';

import type { DataGridAppearance } from './data_grid';
import { DataGrid } from './data_grid';
import type { DataGridHeaderAction } from './data_grid_column';
import { createDataGridColumnHelper } from './data_grid_column';
import { mockDataGridLayout } from './data_grid_layout_mock';
import type { DataGridSortColumn, DataGridSorting } from './data_grid_sorting';

// EUI's Jest build renders the focus trap that EuiPopover imports as a plain element, so test against
// its browser implementation, which moves focus into the menu.
jest.mock('@elastic/eui/test-env/components/focus_trap', () =>
  jest.requireActual('@elastic/eui/lib/components/focus_trap')
);

interface FieldRow {
  readonly id: string;
  readonly field: string;
  readonly value: string;
}

const rows: FieldRow[] = Array.from({ length: 20 }, (_, index) => ({
  id: `row-${index}`,
  field: `field_${index}`,
  value: `value_${index}`,
}));

const executedActions: string[] = [];
const headerActions: DataGridHeaderAction[] = [
  {
    id: 'move-left',
    label: 'Move left',
    icon: 'sortLeft',
    disabled: true,
    onExecute: () => executedActions.push('move-left'),
  },
  {
    id: 'move-right',
    label: 'Move right',
    icon: 'sortRight',
    onExecute: () => executedActions.push('move-right'),
  },
  {
    id: 'reset-width',
    label: 'Reset width',
    icon: 'refresh',
    announcement: 'Value width reset',
    onExecute: () => executedActions.push('reset-width'),
  },
];

const columnHelper = createDataGridColumnHelper<FieldRow>();
const fieldColumn = columnHelper.accessor({
  id: 'field',
  header: 'Field',
  getValue: (row) => row.field,
  getTextValue: ({ value }) => value,
  renderCell: ({ value }) => value,
});
const createValueColumn = (header: React.ReactNode = 'Value', sortable?: boolean) =>
  columnHelper.accessor({
    id: 'value',
    header,
    ariaLabel: 'Value',
    getValue: (row) => row.value,
    getTextValue: ({ value }) => value,
    renderCell: ({ value }) => value,
    sortable,
    valueType: 'number',
    headerActions,
  });

interface TestGridProps {
  readonly valueHeader?: React.ReactNode;
  readonly isValueSortable?: boolean;
  readonly sorting?: DataGridSorting;
  readonly appearance?: DataGridAppearance;
  readonly onHostKeyDown?: (key: string) => void;
}

// The host stands in for a container such as a flyout, which handles keys that bubble out of the
// grid through the React tree.
const TestGrid = ({
  valueHeader,
  isValueSortable,
  sorting,
  appearance,
  onHostKeyDown = () => undefined,
}: TestGridProps) => (
  <div role="presentation" onKeyDown={({ key }) => onHostKeyDown(key)}>
    <button type="button">Outside the grid</button>
    <DataGrid
      ariaLabel="Fields"
      columns={[fieldColumn, createValueColumn(valueHeader, isValueSortable)]}
      rows={rows}
      getRowId={({ id }) => id}
      sorting={sorting}
      appearance={appearance}
    />
  </div>
);

interface SortedTestGridProps {
  readonly initialSort: readonly DataGridSortColumn[];
  readonly onSort: (columns: readonly DataGridSortColumn[]) => void;
}

// Applies each sort, as a consumer does.
const SortedTestGrid = ({ initialSort, onSort }: SortedTestGridProps) => {
  const [columns, setColumns] = useState(initialSort);
  return (
    <TestGrid
      sorting={{
        columns,
        onSort: (nextColumns) => {
          onSort(nextColumns);
          setColumns(nextColumns);
        },
      }}
    />
  );
};

const renderGrid = (props: TestGridProps = {}) => {
  const user = userEvent.setup();
  const result = render(<TestGrid {...props} />);
  return { user, ...result };
};

const getHeader = (name: string) => screen.getByRole('columnheader', { name });
const getMenu = () => screen.getByRole('dialog', { name: 'Value column actions' });
const getMenuButton = (name = 'Value') =>
  screen.getByRole('button', { name: `${name}. Click to view column header actions.` });
const MENU_HINT = "Press the Enter key to view this column's actions.";

describe('DataGrid headers', () => {
  let restoreLayout: () => void;

  beforeEach(() => {
    executedActions.length = 0;
    restoreLayout = mockDataGridLayout({ viewportHeight: 340, rowHeight: 34 });
  });

  afterEach(() => {
    restoreLayout();
  });

  it('moves along the header row, and between the headers and the rows', async () => {
    const { user } = renderGrid();

    await user.tab();
    await user.tab();
    expect(getHeader('Field')).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(getHeader('Value')).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('gridcell', { name: 'value_0' })).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(getHeader('Value')).toHaveFocus();
    await user.keyboard('{Home}');
    expect(getHeader('Field')).toHaveFocus();
    await user.keyboard('{End}');
    expect(getHeader('Value')).toHaveFocus();
    await user.keyboard('{Control>}{Home}{/Control}');
    expect(screen.getByRole('gridcell', { name: 'field_0' })).toHaveFocus();
  });

  it('opens the menu on Enter, moves through the items that can run, and runs one, returning focus to the header and announcing the result', async () => {
    const { user } = renderGrid();
    const header = getHeader('Value');
    await user.click(header);
    expect(header).toHaveAccessibleDescription(MENU_HINT);

    await user.keyboard('{Enter}');

    const menuItems = within(getMenu()).getAllByRole('button');
    expect(menuItems.map(({ textContent }) => textContent)).toEqual([
      'Move left',
      'Move right',
      'Reset width',
    ]);
    expect(menuItems[0]).toBeDisabled();
    await waitFor(() => expect(menuItems[1]).toHaveFocus());
    await user.keyboard('{ArrowDown}');
    expect(menuItems[2]).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(menuItems[1]).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(menuItems[2]).toHaveFocus();

    await user.keyboard('{Enter}');

    expect(executedActions).toEqual(['reset-width']);
    await waitFor(() => expect(header).toHaveFocus());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Value width reset'));
  });

  it('closes the menu on Escape, which goes no further, and on a pointer down outside, which places focus', async () => {
    const hostKeys: string[] = [];
    const { user } = renderGrid({ onHostKeyDown: (key) => hostKeys.push(key) });
    const header = getHeader('Value');
    await user.click(header);

    await user.keyboard('{Enter}');
    await waitFor(() => expect(within(getMenu()).getAllByRole('button')[1]).toHaveFocus());
    await user.keyboard('{Escape}');

    await waitFor(() => expect(header).toHaveFocus());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(hostKeys).not.toContain('Escape');

    await user.keyboard('{Enter}');
    await waitFor(() => expect(within(getMenu()).getAllByRole('button')[1]).toHaveFocus());
    const outsideButton = screen.getByRole('button', { name: 'Outside the grid' });
    await user.click(outsideButton);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(outsideButton).toHaveFocus();
    expect(executedActions).toEqual([]);
  });

  it("moves through the header's content and menu button with F2 and Tab, and returns on Escape", async () => {
    const { user } = renderGrid({
      valueHeader: (
        <>
          Value <a href="https://example.com/value">docs</a>
        </>
      ),
    });
    const header = getHeader('Value');
    const link = within(header).getByRole('link', { name: 'docs' });
    await user.click(header);

    await user.keyboard('{F2}');
    expect(link).toHaveFocus();
    await user.tab();
    expect(getMenuButton()).toHaveFocus();
    await user.tab();
    expect(link).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(header).toHaveFocus();
  });

  it('opens the menu from its button, but not from a click on the header, and has none while the header is hidden', async () => {
    const { user, rerender } = renderGrid();

    await user.click(within(getHeader('Value')).getByText('Value'));
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.click(getMenuButton());
    expect(getMenu()).toBeVisible();

    rerender(<TestGrid appearance={{ header: 'hidden' }} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByTestId('discoverDataGridHeaderMenuButton')).toBeNull();
  });

  it('aligns the header and cells of a number column to the end, and not those of a text column', () => {
    renderGrid();

    expect(within(getHeader('Value')).getByText('Value')).toHaveStyle({ textAlign: 'end' });
    expect(screen.getByRole('gridcell', { name: 'value_0' })).toHaveStyle({ textAlign: 'end' });
    expect(within(getHeader('Field')).getByText('Field')).not.toHaveStyle({ textAlign: 'end' });
    expect(screen.getByRole('gridcell', { name: 'field_0' })).not.toHaveStyle({ textAlign: 'end' });
  });

  describe('sorting', () => {
    const sortBy = async (user: UserEvent, columnName: string, itemName: string) => {
      await user.click(getMenuButton(columnName));
      const menu = screen.getByRole('dialog', { name: `${columnName} column actions` });
      await user.click(within(menu).getByRole('button', { name: itemName }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    };

    it('sorts from the header menus, keeping the sort on a column it does not render', async () => {
      const user = userEvent.setup();
      const onSort = jest.fn();
      const timestampSort: DataGridSortColumn = { columnId: 'timestamp', direction: 'desc' };
      render(<SortedTestGrid initialSort={[timestampSort]} onSort={onSort} />);

      await sortBy(user, 'Field', 'Sort A-Z');
      await sortBy(user, 'Field', 'Sort Z-A');
      await sortBy(user, 'Value', 'Sort Low-High');
      await sortBy(user, 'Field', 'Unsort Z-A');

      expect(onSort.mock.calls).toEqual([
        [[timestampSort, { columnId: 'field', direction: 'asc' }]],
        [[timestampSort, { columnId: 'field', direction: 'desc' }]],
        [
          [
            timestampSort,
            { columnId: 'field', direction: 'desc' },
            { columnId: 'value', direction: 'asc' },
          ],
        ],
        [[timestampSort, { columnId: 'value', direction: 'asc' }]],
      ]);
    });

    it('shows the sort with an arrow, aria-sort for a single sorted column and a description for several, which names a column it does not render by its ID', () => {
      const onSort = () => undefined;
      const { rerender } = render(
        <TestGrid sorting={{ columns: [{ columnId: 'value', direction: 'desc' }], onSort }} />
      );
      expect(getHeader('Value')).toHaveAttribute('aria-sort', 'descending');
      expect(
        within(getHeader('Value')).getByTestId('discoverDataGridHeaderSortArrow')
      ).toBeVisible();
      expect(
        within(getHeader('Field')).queryByTestId('discoverDataGridHeaderSortArrow')
      ).toBeNull();

      rerender(
        <TestGrid
          sorting={{
            columns: [
              { columnId: 'timestamp', direction: 'desc' },
              { columnId: 'field', direction: 'asc' },
            ],
            onSort,
          }}
        />
      );
      expect(getHeader('Field')).not.toHaveAttribute('aria-sort');
      expect(getHeader('Field')).toHaveAccessibleDescription(
        `Sorted by timestamp, descending, then sorted by Field, ascending. ${MENU_HINT}`
      );
      expect(getHeader('Value')).toHaveAccessibleDescription(MENU_HINT);
    });

    it("starts a data column's menu with its sort items, disabled when the column cannot be sorted", async () => {
      const user = userEvent.setup();
      render(
        <TestGrid isValueSortable={false} sorting={{ columns: [], onSort: () => undefined }} />
      );

      await user.click(getMenuButton());

      const menuItems = within(getMenu()).getAllByRole('button');
      expect(menuItems.map(({ textContent }) => textContent)).toEqual([
        'Sort Low-High',
        'Sort High-Low',
        'Move left',
        'Move right',
        'Reset width',
      ]);
      expect(menuItems[0]).toBeDisabled();
      expect(menuItems[1]).toBeDisabled();
    });
  });
});
