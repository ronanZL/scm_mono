import type { ButtonProps as AntButtonProps } from 'antd';
import { Button as AntButton } from 'antd';
import clsx from 'clsx';
import React from 'react';
import styles from './index.module.less';

export type ButtonProps = AntButtonProps & {
  /**
   * 统一的前缀 class，用于全局样式 patch 时更好定位
   */
  'data-ui'?: string;
};

const Button: React.FC<
  Omit<ButtonProps, 'type'> & {
    type?:
      | 'link'
      | 'text'
      | 'default'
      | 'primary'
      | 'dashed'
      | 'soft'
      | undefined;
  }
> = (props) => {
  const { type, className, ...restProps } = props;
  if (type === 'soft') {
    return (
      <AntButton data-ui="Button" className={clsx(className, styles.softBtn)} {...restProps} />
    );
  }
  return <AntButton data-ui="Button" {...restProps} type={type} className={className} />;
};
Button.displayName = 'Button';

export default Button;
