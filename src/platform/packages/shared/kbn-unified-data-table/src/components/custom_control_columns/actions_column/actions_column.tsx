/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the "Elastic License
 * 2.0", the "GNU Affero General Public License v3.0 only", and the "Server Side
 * Public License v 1"; you may not use this file except in compliance with, at
 * your election, the "Elastic License 2.0", the "GNU Affero General Public
 * License v3.0 only", or the "Server Side Public License, v 1".
 */

import type { EuiDataGridCellValueElementProps, RenderCellValue } from '@elastic/eui';
import { EuiFlexGroup } from '@elastic/eui';
import React from 'react';
import type { RowControlColumn, RowControlRowProps } from '@kbn/discover-utils';
import { useControlColumn } from '../../../hooks/use_control_column';
import { DEFAULT_CONTROL_COLUMN_WIDTH } from '../../../constants';
import type { RowControlSlot } from '../additional_row_control';
import { getAdditionalRowControlColumns } from '../additional_row_control';
import { ActionsHeader } from './actions_header';

const COLUMN_ID = 'actions';

/** A row's actions: its built-in controls, such as the expand button, then the profile's row controls. */
export const ActionsCell = ({
  actions,
  record,
  rowIndex,
  children,
}: React.PropsWithChildren<
  RowControlRowProps & {
    actions: RowControlSlot[];
  }
>) => (
  <EuiFlexGroup
    data-test-subj="unifiedDataTable_actionsColumnCell"
    responsive={false}
    alignItems="center"
    gutterSize="none"
  >
    {children}
    {actions.map((Action, index) => (
      <Action key={index} record={record} rowIndex={rowIndex} columnId={COLUMN_ID} />
    ))}
  </EuiFlexGroup>
);

export const getActionsColumn = ({
  baseColumns,
  rowAdditionalLeadingControls,
  visibleRowLeadingControls,
}: {
  baseColumns: RenderCellValue[];
  rowAdditionalLeadingControls?: RowControlColumn[];
  visibleRowLeadingControls?: number;
}) => {
  if (!baseColumns.length && !rowAdditionalLeadingControls?.length) {
    return null;
  }

  const { columns: actions, totalWidth } = getAdditionalRowControlColumns(
    rowAdditionalLeadingControls,
    visibleRowLeadingControls
  );
  const columnWidth = baseColumns.length * DEFAULT_CONTROL_COLUMN_WIDTH + totalWidth;

  const EuiActionsCell = (props: EuiDataGridCellValueElementProps) => {
    const { record, rowIndex } = useControlColumn(props);
    if (!record) return null;
    return (
      <ActionsCell actions={actions} record={record} rowIndex={rowIndex}>
        {baseColumns.map((Action, idx) => (
          <Action key={idx} {...props} />
        ))}
      </ActionsCell>
    );
  };

  return {
    id: COLUMN_ID,
    width: columnWidth,
    headerCellProps: { className: 'unifiedDataTable__headerCell' },
    rowCellRender: (props: EuiDataGridCellValueElementProps) => <EuiActionsCell {...props} />,
    headerCellRender: () => <ActionsHeader maxWidth={columnWidth} />,
  };
};
