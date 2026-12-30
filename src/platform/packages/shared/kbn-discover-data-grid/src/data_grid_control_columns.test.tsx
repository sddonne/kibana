/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the "Elastic License
 * 2.0", the "GNU Affero General Public License v3.0 only", and the "Server Side
 * Public License v 1"; you may not use this file except in compliance with, at
 * your election, the "Elastic License 2.0", the "GNU Affero General Public
 * License v3.0 only", or the "Server Side Public License, v 1".
 */

import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe, { type AxeResults } from 'axe-core';

import type { DataGridProps } from './data_grid';
import { DataGrid } from './data_grid';
import type { DataGridControlColumn } from './data_grid_column';
import { createDataGridColumnHelper } from './data_grid_column';
import { mockDataGridLayout } from './data_grid_layout_mock';

interface FieldRow {
  readonly id: string;
  readonly value: string;
}

const GRID_WIDTH = 600;

const rows: FieldRow[] = Array.from({ length: 100 }, (_, index) => ({
  id: `field-${index}`,
  value: `value-${index}`,
}));

const columnHelper = createDataGridColumnHelper<FieldRow>();
const fieldColumn = columnHelper.accessor({
  id: 'field',
  header: 'Field',
  rowHeader: true,
  getValue: (row) => row.id,
  getTextValue: ({ value }) => value,
  renderCell: ({ value }) => value,
});
const valueColumn = columnHelper.accessor({
  id: 'value',
  header: 'Value',
  getValue: (row) => row.value,
  getTextValue: ({ value }) => value,
  renderCell: ({ value }) => value,
});

const pinnedRowIds: string[] = [];
const pinColumn: DataGridControlColumn<FieldRow> = {
  id: 'pin',
  ariaLabel: 'Pin field',
  header: <span aria-hidden={true}>Decorative pin</span>,
  width: 32,
  renderCell: ({ rowId }) => (
    <button type="button" onClick={() => pinnedRowIds.push(rowId)}>
      {`Pin ${rowId}`}
    </button>
  ),
};

type GridProps = Partial<Omit<DataGridProps<FieldRow>, 'ariaLabel' | 'rows' | 'getRowId'>>;

const renderGrid = ({
  columns = [fieldColumn, valueColumn],
  leadingControlColumns = [pinColumn],
  ...props
}: GridProps = {}) =>
  render(
    <>
      <button type="button">Before grid</button>
      <DataGrid
        ariaLabel="Fields"
        columns={columns}
        leadingControlColumns={leadingControlColumns}
        rows={rows}
        getRowId={(row) => row.id}
        {...props}
      />
    </>
  );

describe('DataGrid control columns', () => {
  let restoreLayout: () => void;

  beforeEach(() => {
    pinnedRowIds.length = 0;
    restoreLayout = mockDataGridLayout({ width: GRID_WIDTH });
  });

  afterEach(() => {
    restoreLayout();
  });

  it('renders control columns first, at their fixed width, and counts them in the column indexes', () => {
    renderGrid();

    const grid = screen.getByRole('grid', { name: 'Fields' });
    expect(grid.getAttribute('aria-colcount')).toBe('3');
    expect(grid.style.getPropertyValue('--kbn-data-grid-columns')).toBe('32px 284px 284px');
    expect(
      ['Pin field', 'Field', 'Value'].map((name) =>
        screen.getByRole('columnheader', { name }).getAttribute('aria-colindex')
      )
    ).toEqual(['1', '2', '3']);

    const firstRow = within(screen.getAllByRole('row')[1]);
    expect(
      [
        firstRow.getByRole('gridcell', { name: 'Pin field-0' }),
        firstRow.getByRole('rowheader', { name: 'field-0' }),
        firstRow.getByRole('gridcell', { name: 'value-0' }),
      ].map((cell) => cell.getAttribute('aria-colindex'))
    ).toEqual(['1', '2', '3']);
  });

  it('names a control header by its label, then its content, and moves into its button on Enter or F2 and out on Escape or F2', async () => {
    const user = userEvent.setup();
    renderGrid({
      leadingControlColumns: [
        {
          ...pinColumn,
          header: (
            <button type="button" onClick={() => pinnedRowIds.push('all')}>
              Pin all
            </button>
          ),
        },
      ],
    });
    const header = screen.getByRole('columnheader', { name: 'Pin field Pin all' });
    const button = within(header).getByRole('button', { name: 'Pin all' });

    await user.tab();
    await user.tab();
    expect(header).toHaveFocus();
    expect(header).toHaveAccessibleDescription(
      "Press the Enter key to interact with this cell's contents."
    );

    await user.keyboard('{Enter}');
    expect(button).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(pinnedRowIds).toEqual(['all']);
    await user.keyboard('{Escape}');
    expect(header).toHaveFocus();

    await user.keyboard('{F2}');
    expect(button).toHaveFocus();
    await user.keyboard('{F2}');
    expect(header).toHaveFocus();
  });

  it('activates a control header on Enter or Space, keeps focus on it, announces the result, and still moves into its content on F2', async () => {
    const user = userEvent.setup();
    renderGrid({
      leadingControlColumns: [
        {
          ...pinColumn,
          header: (
            <button type="button" onClick={() => pinnedRowIds.push('all')}>
              Pin all
            </button>
          ),
          onHeaderActivate: () => {
            pinnedRowIds.push('all');
            return 'Pinned all fields.';
          },
        },
      ],
    });
    const header = screen.getByRole('columnheader', { name: 'Pin field Pin all' });

    await user.tab();
    await user.tab();
    expect(header).toHaveFocus();
    expect(header).toHaveAccessibleDescription('Press the Enter key to activate this cell.');

    await user.keyboard('{Enter}');
    expect(pinnedRowIds).toEqual(['all']);
    expect(header).toHaveFocus();
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Pinned all fields.'));

    await user.keyboard(' ');
    expect(pinnedRowIds).toEqual(['all', 'all']);
    expect(header).toHaveFocus();

    await user.keyboard('{F2}');
    expect(within(header).getByRole('button', { name: 'Pin all' })).toHaveFocus();
  });

  it('gives control columns no resize handle', () => {
    renderGrid();

    const grid = screen.getByRole('grid');

    expect(grid.querySelector('[data-resize-handle="pin"]')).toBeNull();
    expect(grid.querySelector('[data-resize-handle="field"]')).not.toBeNull();
  });

  it('renders control columns in a grid without a row header column', () => {
    renderGrid({ columns: [valueColumn] });

    const firstRow = within(screen.getAllByRole('row')[1]);
    expect(firstRow.getByRole('gridcell', { name: 'Pin field-0' })).toBeVisible();
    expect(firstRow.getByRole('gridcell', { name: 'value-0' })).toBeVisible();
    expect(screen.queryByRole('rowheader')).toBeNull();
  });

  it('requires a non-empty control column accessible name', () => {
    expect(() => renderGrid({ leadingControlColumns: [{ ...pinColumn, ariaLabel: ' ' }] })).toThrow(
      'Data grid control column "pin" requires a non-empty accessible name.'
    );
  });

  it('requires column IDs to be unique across control and data columns', () => {
    expect(() => renderGrid({ leadingControlColumns: [{ ...pinColumn, id: 'value' }] })).toThrow(
      'Data grid column ID "value" must be unique.'
    );
  });

  it('enters the grid on the control header, moves into a control cell on Enter, and returns on Escape', async () => {
    const user = userEvent.setup();
    renderGrid();
    const cell = screen.getByRole('gridcell', { name: 'Pin field-0' });

    await user.tab();
    await user.tab();
    expect(screen.getByRole('columnheader', { name: 'Pin field' })).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    await waitFor(() => expect(cell).toHaveFocus());

    await user.keyboard('{Enter}');
    expect(within(cell).getByRole('button', { name: 'Pin field-0' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(pinnedRowIds).toEqual(['field-0']);

    await user.keyboard('{Escape}');
    expect(cell).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('rowheader', { name: 'field-0' })).toHaveFocus();
  });

  describe('with an action', () => {
    const pinColumnWithAction: DataGridControlColumn<FieldRow> = {
      ...pinColumn,
      onActivate: ({ rowId }) => {
        pinnedRowIds.push(rowId);
        return `Pinned ${rowId}.`;
      },
    };

    it('runs the action on Enter or Space, keeps focus on the cell, and announces the result', async () => {
      const user = userEvent.setup();
      renderGrid({ leadingControlColumns: [pinColumnWithAction] });
      const cell = screen.getByRole('gridcell', { name: 'Pin field-0' });
      await user.tab();
      await user.tab();
      await user.keyboard('{ArrowDown}');
      await waitFor(() => expect(cell).toHaveFocus());

      await user.keyboard('{Enter}');
      expect(pinnedRowIds).toEqual(['field-0']);
      expect(cell).toHaveFocus();
      await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Pinned field-0.'));

      await user.keyboard(' ');
      expect(pinnedRowIds).toEqual(['field-0', 'field-0']);
      expect(cell).toHaveFocus();
    });

    it('describes what Enter does, and still moves into the control on F2', async () => {
      const user = userEvent.setup();
      renderGrid({ leadingControlColumns: [pinColumnWithAction] });
      const cell = screen.getByRole('gridcell', { name: 'Pin field-0' });
      await user.tab();
      await user.tab();
      await user.keyboard('{ArrowDown}');
      await waitFor(() => expect(cell).toHaveFocus());

      expect(cell).toHaveAccessibleDescription('Press the Enter key to activate this cell.');
      await user.keyboard('{F2}');
      expect(within(cell).getByRole('button', { name: 'Pin field-0' })).toHaveFocus();
      expect(pinnedRowIds).toEqual([]);
    });
  });

  it('leaves the clipboard unchanged when copying a control cell, and announces that it has no value', async () => {
    renderGrid();
    const cell = screen.getByRole('gridcell', { name: 'Pin field-0' });
    act(() => cell.focus());
    const setData = jest.fn();

    expect(fireEvent.copy(cell, { clipboardData: { setData } })).toBe(true);

    expect(setData).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toContain('This cell has no value to copy.')
    );
  });

  it('has no axe violations', async () => {
    const { container } = renderGrid();

    // The grid's live region updates on a timer, while axe is still running.
    const { violations }: AxeResults = await act(() =>
      axe.run(container, {
        // JSDOM has no layout or computed colors, so contrast cannot be evaluated.
        rules: { 'color-contrast': { enabled: false } },
      })
    );

    expect(
      violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) }))
    ).toEqual([]);
  });
});
