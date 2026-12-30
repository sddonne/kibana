/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the "Elastic License
 * 2.0", the "GNU Affero General Public License v3.0 only", and the "Server Side
 * Public License v 1"; you may not use this file except in compliance with, at
 * your election, the "Elastic License 2.0", the "GNU Affero General Public
 * License v3.0 only", or the "Server Side Public License, v 1".
 */

import React from 'react';
import { render, screen } from '@testing-library/react';
import { getRowMenuControlColumn } from './row_menu_control_column';
import { createAvailableControlsGetter } from './row_control_column';
import { dataTableContextRowsMock } from '../../../../__mocks__/table_context';
import { mockRowAdditionalLeadingControls } from '../../../../__mocks__/external_control_columns';
import userEvent from '@testing-library/user-event';

describe('getRowMenuControlColumn', () => {
  const record = dataTableContextRowsMock[1];

  it('should render the component', async () => {
    const mockClick = jest.fn();
    const props = {
      id: 'test_row_menu_control',
      render: jest.fn((Control, rowProps) => (
        <Control
          label={`test-${rowProps.rowIndex}`}
          tooltipContent={`test-${rowProps.rowIndex}`}
          iconType="heart"
          onClick={mockClick}
        />
      )),
    };
    const RowMenuControlColumn = getRowMenuControlColumn(
      createAvailableControlsGetter([
        props,
        mockRowAdditionalLeadingControls[0],
        mockRowAdditionalLeadingControls[1],
      ])
    );
    render(<RowMenuControlColumn rowIndex={1} record={record} columnId={props.id} />);
    const menuButton = screen.getByTestId(
      'unifiedDataTable_additionalRowControl_test_row_menu_controlMenu'
    );
    expect(menuButton).toBeInTheDocument();

    await userEvent.click(menuButton);

    expect(screen.getByTestId('exampleRowControl-chartBarVerticalStack')).toBeInTheDocument();
    expect(screen.getByTestId('exampleRowControl-heart')).toBeInTheDocument();

    const button = screen.getByTestId('unifiedDataTable_rowMenu_test_row_menu_control');
    expect(button).toBeInTheDocument();

    await userEvent.click(button);

    expect(mockClick).toHaveBeenCalledWith({ record, rowIndex: 1 });
  });
});
