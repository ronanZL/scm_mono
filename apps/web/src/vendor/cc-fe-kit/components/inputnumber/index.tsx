import type { InputNumberProps as AntInputNumberProps } from 'antd';
import { InputNumber as AntInputNumber } from 'antd';
import clsx from 'clsx';
import React from 'react';
import CustomInputNumber, { type CustomInputNumberProps } from './custom-input-number';

// 提取两个组件共有的基础 props
type BaseInputNumberProps = {
  /**
   * 统一的前缀 class，用于全局样式 patch 时更好定位
   */
  'data-ui'?: string;
  className?: string;
  style?: React.CSSProperties;
  disabled?: boolean;
  id?: string;
};

// Antd 模式的 InputNumber Props
type AntdInputNumberProps = BaseInputNumberProps &
  AntInputNumberProps & {
    mode?: 'antd';
  };

// MT 模式的 InputNumber Props（需要 label）
type MtInputNumberProps = BaseInputNumberProps &
  Omit<CustomInputNumberProps, 'onChange' | 'className' | 'style' | 'disabled' | 'id' | 'data-ui'> & {
    mode: 'mt';
    /**
     * 变化时的回调函数
     * MT 模式下，onChange 接收 value 而不是 event
     */
    onChange?: (value: string | number | null) => void;
  };

// 根据 mode 决定接受的 props 类型
export type InputNumberProps = AntdInputNumberProps | MtInputNumberProps;

// 类型守卫函数
const isMtMode = (props: InputNumberProps): props is MtInputNumberProps => {
  return props.mode === 'mt';
};

const InputNumber = React.forwardRef<unknown, InputNumberProps>((props, ref) => {
  const { className, 'data-ui': dataUi = 'InputNumber', ...restProps } = props;

  if (isMtMode(props)) {
    // MT 模式：使用 CustomPriceInput
    const mtProps = restProps as Omit<MtInputNumberProps, 'mode' | 'data-ui' | 'className'>;
    return (
      <CustomInputNumber
        ref={ref as React.Ref<React.ComponentRef<typeof CustomInputNumber>>}
        data-ui={dataUi}
        className={clsx('msu-mt-inputnumber', className)}
        {...mtProps}
      />
    );
  }

  // Antd 模式：使用 AntInputNumber
  return (
    <AntInputNumber
      ref={ref as React.Ref<React.ComponentRef<typeof AntInputNumber>>}
      data-ui={dataUi}
      className={clsx('msu-inputnumber', className)}
      {...(restProps as Omit<AntdInputNumberProps, 'mode' | 'data-ui' | 'className'>)}
    />
  );
}) as React.ForwardRefExoticComponent<
  InputNumberProps & React.RefAttributes<unknown>
>;

InputNumber.displayName = 'InputNumber';

export default InputNumber;
