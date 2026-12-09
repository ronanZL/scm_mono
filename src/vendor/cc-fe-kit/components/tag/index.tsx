import React from 'react';
import { Checkbox, Tag as AntTag } from 'antd';
import type { TagProps as AntTagProps } from 'antd';
import { CloseOutlined } from '@ant-design/icons';
import clsx from 'clsx';
import './index.less';

export type TagProps = Omit<AntTagProps, 'onChange'> & {
  /**
   * 统一的前缀 class，用于全局样式 patch 时更好定位
   */
  'data-ui'?: string;
  /**
   * 传入后进入可勾选模式（左侧复选框 + 右侧 Tag）。为 true 表示选中，为 false 表示未选中。
   */
  checked?: boolean;
  /**
   * 可勾选模式下选中状态变化回调
   */
  onChange?: (checked: boolean) => void;
};

const Tag = React.forwardRef<HTMLSpanElement, TagProps>(
  (
    {
      className,
      'data-ui': dataUi = 'Tag',
      closable,
      closeIcon,
      onClose,
      checked,
      onChange,
      ...props
    },
    ref,
  ) => {
    const isClosable = closable ?? (closeIcon !== undefined && closeIcon !== false);
    const showCloseOutside = isClosable && onClose;
    const isCheckable = checked !== undefined;

    // 可勾选 + 可删除：Checkbox + Tag + 关闭按钮
    if (isCheckable && showCloseOutside) {
      return (
        <span
          className={clsx('msu-tag-wrapper', className)}
          data-ui={dataUi}
        >
          <label className="msu-tag-checkable-label">
            <Checkbox
              checked={checked}
              onChange={(e) => onChange?.(e.target.checked)}
            />
            <AntTag
              ref={ref}
              data-ui={dataUi}
              className={clsx('msu-tag')}
              {...props}
            />
          </label>
          <span
            className="msu-tag-close"
            role="button"
            tabIndex={0}
            aria-label="关闭"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onClose(e);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClose(e as unknown as React.MouseEvent<HTMLSpanElement>);
              }
            }}
          >
            {closeIcon === true || closeIcon === undefined
              ? <CloseOutlined style={{ fontSize: 14 }} />
              : closeIcon}
          </span>
        </span>
      );
    }

    // 仅可勾选
    if (isCheckable) {
      return (
        <label
          className={clsx('msu-checkable-tag-wrapper', className)}
          data-ui={dataUi}
        >
          <Checkbox
            checked={checked}
            onChange={(e) => onChange?.(e.target.checked)}
          />
          <AntTag
            ref={ref}
            data-ui={dataUi}
            className={clsx('msu-tag')}
            {...props}
          />
        </label>
      );
    }

    // 仅可删除
    if (showCloseOutside) {
      return (
        <span
          className={clsx('msu-tag-wrapper', className)}
          data-ui={dataUi}
        >
          <AntTag
            ref={ref}
            data-ui={dataUi}
            className={clsx('msu-tag')}
            closable={false}
            {...props}
          />
          <span
            className="msu-tag-close"
            role="button"
            tabIndex={0}
            aria-label="关闭"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onClose(e);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClose(e as unknown as React.MouseEvent<HTMLSpanElement>);
              }
            }}
          >
            {closeIcon === true || closeIcon === undefined
              ? <CloseOutlined style={{ fontSize: 14 }} />
              : closeIcon}
          </span>
        </span>
      );
    }

    return (
      <AntTag
        ref={ref}
        data-ui={dataUi}
        className={clsx('msu-tag', className)}
        closable={closable}
        closeIcon={closeIcon}
        onClose={onClose}
        {...props}
      />
    );
  },
);

Tag.displayName = 'Tag';

export default Tag;