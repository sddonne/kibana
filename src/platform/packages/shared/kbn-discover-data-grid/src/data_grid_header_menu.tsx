/*
 * Copyright Elasticsearch B.V. and/or licensed to Elasticsearch B.V. under one
 * or more contributor license agreements. Licensed under the "Elastic License
 * 2.0", the "GNU Affero General Public License v3.0 only", and the "Server Side
 * Public License v 1"; you may not use this file except in compliance with, at
 * your election, the "Elastic License 2.0", the "GNU Affero General Public
 * License v3.0 only", or the "Server Side Public License, v 1".
 */

import React, { useCallback, useId, useMemo, useRef } from 'react';
import type { KeyboardEvent, MutableRefObject } from 'react';
import { css } from '@emotion/react';
import type { UseEuiTheme } from '@elastic/eui';
import {
  EuiButtonIcon,
  EuiListGroup,
  EuiListGroupItem,
  EuiPopover,
  keys,
  useEuiMemoizedStyles,
} from '@elastic/eui';
import { i18n } from '@kbn/i18n';

import { getWrappedTabStop } from './data_grid_cell_keyboard';
import type { DataGridHeaderAction } from './data_grid_column';
import { NAVIGATION_KEYS } from './data_grid_navigation';

/**
 * Where focus goes when the menu closes: back to the header, or nowhere, after a pointer down
 * outside the menu, which places it.
 */
export type DataGridHeaderMenuCloseFocus = 'header' | 'none';

interface DataGridHeaderMenuProps {
  /** Plain text that names the column in the menu's labels. */
  readonly columnName: string;
  readonly actions: readonly DataGridHeaderAction[];
  readonly isOpen: boolean;
  readonly panelRef: MutableRefObject<HTMLElement | null>;
  readonly onToggle: () => void;
  readonly onClose: (focus: DataGridHeaderMenuCloseFocus) => void;
  readonly onRun: (action: DataGridHeaderAction) => void;
}

/** A header's menu button, shown while the header is hovered or has focus, and its menu. */
export const DataGridHeaderMenu = ({
  columnName,
  actions,
  isOpen,
  panelRef,
  onToggle,
  onClose,
  onRun,
}: DataGridHeaderMenuProps): React.ReactElement => {
  const styles = useEuiMemoizedStyles(getDataGridHeaderMenuStyles);
  const menuId = useId();
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const setPanelRef = useCallback(
    (panel: HTMLElement | null) => {
      panelRef.current = panel;
    },
    [panelRef]
  );
  // Up and Down move through the items that can run, wrapping around, and Escape closes the menu.
  // Keys that would move the grid stay in the menu, so they neither move the grid nor reach its host.
  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      const { key, target } = event;
      if (key === keys.ESCAPE) {
        event.preventDefault();
        event.stopPropagation();
        onClose('header');
        return;
      }
      if (!NAVIGATION_KEYS.has(key)) {
        return;
      }
      event.stopPropagation();
      if (key !== keys.ARROW_DOWN && key !== keys.ARROW_UP) {
        return;
      }
      const items = Array.from(
        panelRef.current?.querySelectorAll<HTMLButtonElement>('button:enabled') ?? []
      );
      if (items.length === 0 || !(target instanceof Node)) {
        return;
      }
      event.preventDefault();
      getWrappedTabStop(items, target, key === keys.ARROW_UP).focus();
    },
    [onClose, panelRef]
  );
  // The menu button toggles the menu itself. Closing returns focus to the header, so the popover's
  // own focus return is off.
  const focusTrapProps = useMemo(
    () => ({
      returnFocus: false,
      clickOutsideDisables: false,
      onClickOutside: ({ target }: Event) => {
        if (target instanceof Node && buttonRef.current?.contains(target)) {
          return;
        }
        onClose('none');
      },
    }),
    [onClose]
  );

  return (
    <EuiPopover
      isOpen={isOpen}
      closePopover={() => onClose('header')}
      button={
        // eslint-disable-next-line @elastic/eui/tooltip-button-icon-wrap -- EuiDataGrid parity: its header actions button has no tooltip
        <EuiButtonIcon
          buttonRef={buttonRef}
          iconType="ellipsis"
          iconSize="s"
          color="text"
          css={[styles.button, isOpen && styles.openButton]}
          aria-label={i18n.translate('discoverDataGrid.headerMenu.buttonAriaLabel', {
            defaultMessage: '{columnName}. Click to view column header actions.',
            values: { columnName },
          })}
          data-test-subj="discoverDataGridHeaderMenuButton"
          onClick={onToggle}
        />
      }
      css={styles.popover}
      anchorPosition="downRight"
      panelPaddingSize="s"
      panelRef={setPanelRef}
      panelProps={{ id: menuId, onKeyDown, 'data-test-subj': 'discoverDataGridHeaderMenu' }}
      // Focus starts on the first item that can run, or on the menu when none can.
      initialFocus={`[id="${menuId}"] button:enabled`}
      focusTrapProps={focusTrapProps}
      aria-label={i18n.translate('discoverDataGrid.headerMenu.menuAriaLabel', {
        defaultMessage: '{columnName} column actions',
        values: { columnName },
      })}
      popoverScreenReaderText={i18n.translate('discoverDataGrid.headerMenu.navigationDescription', {
        defaultMessage:
          'To navigate through the list of column actions, press the Tab or Up and Down arrow keys.',
      })}
    >
      <EuiListGroup>
        {actions.map((action) => (
          <EuiListGroupItem
            key={action.id}
            label={action.label}
            iconType={action.icon}
            color="text"
            isDisabled={action.disabled}
            data-test-subj={action['data-test-subj']}
            onClick={() => onRun(action)}
          />
        ))}
      </EuiListGroup>
    </EuiPopover>
  );
};

// The button takes no room while it is hidden, so the header's content can use the whole header.
const getDataGridHeaderMenuStyles = ({ euiTheme }: UseEuiTheme) => {
  const shownButton = { marginInlineStart: euiTheme.size.xxs, opacity: 1, transform: 'none' };

  return {
    popover: css({ flex: 'none', lineHeight: 0, marginBlock: `calc(-1 * ${euiTheme.size.xs})` }),
    button: css({
      marginInlineStart: `calc(-1 * ${euiTheme.size.l})`,
      opacity: 0,
      transform: 'scale(0.01)',
      '[role="columnheader"]:hover &, [role="columnheader"]:focus-within &': shownButton,
    }),
    openButton: css(shownButton),
  };
};
