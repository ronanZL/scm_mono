import type { AlertProps as AntAlertProps } from 'antd';
import { Alert as AntAlert } from 'antd';
import clsx from 'clsx';
import React from 'react';
import styles from './index.module.less';

export type AlertProps = AntAlertProps & {
  /**
   * 展示模式：outlined 描边，filled 填充
   * @default 'outlined'
   */
  mode?: 'outlined' | 'filled';
  /**
   * 颜色深浅：light 浅色（默认），dark 深色（实色背景、白色文字）
   * @default 'light'
   */
  colorDepth?: 'light' | 'dark';
  /**
   * 统一的前缀 class，用于全局样式 patch 时更好定位
   */
  'data-ui'?: string;
};

const Alert: React.FC<AlertProps> = (props) => {
  const { mode = 'outlined', colorDepth = 'light', className, ...restProps } = props;
  return (
    <AntAlert
      data-ui="Alert"
      className={clsx(
        className,
        mode === 'filled' && styles.filled,
        colorDepth === 'dark' && styles.dark,
      )}
      {...restProps}
    />
  );
};

Alert.displayName = 'Alert';

export default Alert;
