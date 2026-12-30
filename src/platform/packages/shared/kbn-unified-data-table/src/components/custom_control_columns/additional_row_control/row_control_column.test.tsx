/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the "Elastic License
 * 2.0", the "GNU Affero General Public License v3.0 only", and the "Server Side
 * Public License v 1"; you may not use this file except in compliance with, at
 * your election, the "Elastic License 2.0", the "GNU Affero General Public
 * License v3.0 only", or the "Server Side Public License, v 1".
 */

import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { RowControlColumn } from '@kbn/discover-utils';
import { createAvailableControlsGetter, RowControlCell } from './row_control_column';
import { dataTableContextRowsMock } from '../../../../__mocks__/table_context';

describe('RowControlCell', () => {
  const record = dataTableContextRowsMock[1];
  const renderCell = (rowControlColumn: RowControlColumn) =>
    render(<RowControlCell rowControlColumn={rowControlColumn} rowIndex={1} record={record} />);

  it('should render the Control button', async () => {
    const mockClick = jest.fn();
    renderCell({
      id: 'test_row_control',
      render: jest.fn((Control, rowProps) => (
        <Control label={`test-${rowProps.rowIndex}`} iconType="heart" onClick={mockClick} />
      )),
    });
    const button = screen.getByTestId('unifiedDataTable_rowControl_test_row_control');
    expect(button).toBeInTheDocument();

    await userEvent.click(button);

    expect(mockClick).toHaveBeenCalledWith({ record, rowIndex: 1 });
  });

  it('should wrap the Control button with a tooltip when tooltipContent is passed', async () => {
    renderCell({
      id: 'test_row_control',
      render: jest.fn((Control, rowProps) => (
        <Control
          label={`test-${rowProps.rowIndex}`}
          tooltipContent="Control tooltip text!"
          iconType="heart"
          onClick={undefined}
        />
      )),
    });
    const button = screen.getByTestId('unifiedDataTable_rowControl_test_row_control');
    expect(button).toBeInTheDocument();

    await userEvent.hover(button);
    await waitFor(() => {
      expect(screen.getByText('Control tooltip text!')).toBeInTheDocument();
    });
  });
});

describe('createAvailableControlsGetter', () => {
  it('rechecks action availability when a record moves to a different row', () => {
    const record = dataTableContextRowsMock[0];
    const action: RowControlColumn = {
      id: 'first',
      isAvailable: ({ rowIndex }) => rowIndex === 0,
      render: () => <button>First row</button>,
    };
    const getAvailableControls = createAvailableControlsGetter([action]);
    expect(getAvailableControls({ record, rowIndex: 0 })).toEqual([action]);
    expect(getAvailableControls({ record, rowIndex: 1 })).toEqual([]);
  });
});
