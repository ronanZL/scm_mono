import type { SelectProps as AntSelectProps } from 'antd';
import { Select as AntSelect } from 'antd';
import clsx from 'clsx';
import React from 'react';
import './index.less';
import CustomSelect from './custom-select/index';
import type { CustomSelectProps } from './custom-select/index';

export type SelectProps =  Omit<AntSelectProps, 'mode'> & {
  /**
   * 统一的前缀 class，用于全局样式 patch 时更好定位
   */
  'data-ui'?: string;
  mode?: 'multiple' | 'tags' | 'mt';
} & Omit<CustomSelectProps, 'data-ui' | 'className' | 'size'| 'onChange'>;

const Select = React.forwardRef<
  React.ComponentRef<typeof AntSelect>,
  SelectProps
>(({ className, 'data-ui': dataUi = 'Select', ...props }, ref) => {
  const { mode, ...restProps } = props;
  if (mode === 'mt') {
    return (
      <CustomSelect
        data-ui={dataUi}
        className={clsx('msu-select', className)}
        {...(restProps as Omit<CustomSelectProps, 'data-ui' | 'className'>)}
      />
    );
  }

  return (
    <AntSelect
      ref={ref}
      data-ui={dataUi}
      className={clsx('msu-select', className)}
      {...(props as Omit<AntSelectProps, 'mode'>)}
      mode={props.mode as 'multiple' | 'tags' | undefined}
      classNames={{
        popup: {
          root: `msu-select-popup msu-select-popup-${props.size || 'middle'}`
        }
      }}
    />
  );
});

Select.displayName = 'Select';
(Select as typeof Select & {
  Option: typeof AntSelect.Option;
  OptGroup: typeof AntSelect.OptGroup;
}).Option = AntSelect.Option;

(Select as typeof Select & {
  Option: typeof AntSelect.Option;
  OptGroup: typeof AntSelect.OptGroup;
}).OptGroup = AntSelect.OptGroup;

export default Select as typeof Select & {
  Option: typeof AntSelect.Option;
  OptGroup: typeof AntSelect.OptGroup;
};

