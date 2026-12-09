import type { InputProps as AntInputProps } from 'antd';
import { Input as AntInput } from 'antd';
import clsx from 'clsx';
import React, { useCallback, useEffect, useState } from 'react';
import MInput, { type CustomInputProps } from './custom-input';

// 获取 antd Input 的子组件
const AntInputGroup = AntInput.Group;
const AntInputSearch = AntInput.Search;
const AntInputTextArea = AntInput.TextArea;
const AntInputPassword = AntInput.Password;
const AntInputOTP = AntInput.OTP;

// 提取两个组件共有的基础 props
type BaseInputProps = {
  /**
   * 统一的前缀 class，用于全局样式 patch 时更好定位
   */
  'data-ui'?: string;
  className?: string;
  style?: React.CSSProperties;
  disabled?: boolean;
  id?: string;
  allowClear?: boolean;
  /**
   * 是否启用格式化（去除首尾空格，中间连续空格替换为单个空格）
   * @default true
   */
  trim?: boolean;
  /**
   * 正则表达式模式，用于过滤允许的字符
   * 如果设置了 pattern，则根据 pattern 进行格式化，保留 pattern 中的字符，删除其他字符
   */
  pattern?: RegExp | boolean;
};

// Antd 模式的 Input Props
type AntdInputProps = BaseInputProps &
  Omit<AntInputProps, 'pattern'> & {
    mode?: 'antd';
    label?: never; // 明确不接受 label，帮助 TS 区分 MT 模式
  };

// MT 模式的 Input Props（需要 label）
type MtInputProps = BaseInputProps &
  Omit<CustomInputProps, 'onChange' | 'className' | 'style' | 'disabled' | 'id' | 'allowClear' | 'data-ui' | 'inputType'> & {
    mode: 'mt';
    /**
     * 变化时的回调函数
     * MT 模式下，onChange 接收 value 而不是 event
     */
    onChange?: (value: string | number) => void;
  };

// 根据 mode 决定接受的 props 类型
export type InputProps = AntdInputProps | MtInputProps;

// Password 组件的 Props 类型
type AntPasswordProps = React.ComponentProps<typeof AntInputPassword>;

type MtPasswordProps = BaseInputProps &
  Omit<CustomInputProps, 'onChange' | 'className' | 'style' | 'disabled' | 'id' | 'allowClear' | 'data-ui' | 'inputType'> & {
    mode: 'mt';
    /**
     * 变化时的回调函数
     * MT 模式下，onChange 接收 value 而不是 event
     */
    onChange?: (value: string | number) => void;
  };

export type PasswordProps = (AntPasswordProps & { mode?: 'antd' }) | MtPasswordProps;

// 格式化函数：去除首尾空格，中间连续空格替换为单个空格
// 如果设置了 pattern，则根据 pattern 进行格式化，保留 pattern 中的字符，删除其他字符
const formatValue = (val: string, trim: boolean, pattern?: RegExp | boolean): string => {
  if (!trim) {
    return val;
  }

  let result = val.trim().replace(/\s+/g, ' ');

  if (pattern && typeof pattern !== 'boolean') {
    const excludePattern = pattern.source;
    result = result
      .replace(new RegExp(`[^${excludePattern.slice(1, -1)}]`, 'g'), '')
      .replace(/\s+/g, ' ');
  }

  return result;
};

// 类型守卫函数
const isMtMode = (props: InputProps): props is MtInputProps => {
  return props.mode === 'mt';
};

// Antd 模式的 Input 包装组件，支持 trim 和 pattern
const AntdInputWrapper = React.forwardRef<
  React.ComponentRef<typeof AntInput>,
  Omit<AntdInputProps, 'mode' | 'data-ui' | 'className' | 'trim' | 'pattern'> & {
    className?: string;
    'data-ui'?: string;
    trim?: boolean;
    pattern?: RegExp | boolean;
  }
>((props, ref) => {
  const { trim = true, pattern, value, onChange, onBlur, ...otherAntdProps } = props;
  const [inputValue, setInputValue] = useState(value || '');

  // 当外部 value 变化时更新内部状态
  useEffect(() => {
    setInputValue(value || '');
  }, [value]);

  // 处理输入变化
  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const newValue = e.target.value;
      setInputValue(newValue);
      onChange?.(e);
    },
    [onChange],
  );

  // 处理失焦事件，此时进行格式化
  const handleBlur = useCallback(
    (e: React.FocusEvent<HTMLInputElement>) => {
      if (trim) {
        const formattedValue = formatValue(e.target.value, trim, pattern);
        // 如果格式化后的值与输入的值不一致，则更新输入的值
        if (formattedValue !== e.target.value) {
          setInputValue(formattedValue);
          // 创建一个新的事件对象，包含格式化后的值
          const syntheticEvent = {
            ...e,
            target: { ...e.target, value: formattedValue },
          } as React.FocusEvent<HTMLInputElement>;
          onBlur?.(syntheticEvent);
          onChange?.(syntheticEvent as any);
        } else {
          onBlur?.(e);
        }
      } else {
        onBlur?.(e);
      }
    },
    [trim, pattern, onBlur, onChange],
  );

  return (
    <AntInput
      ref={ref}
      value={inputValue}
      onChange={handleChange}
      onBlur={handleBlur}
      {...otherAntdProps}
    />
  );
});

AntdInputWrapper.displayName = 'AntdInputWrapper';

const Input = React.forwardRef<
  React.ComponentRef<typeof AntInput> | React.ComponentRef<typeof MInput>,
  InputProps
>((props, ref) => {
  const { className, 'data-ui': dataUi = 'Input', trim = true, pattern, ...restProps } = props;

  if (isMtMode(props)) {
    // MT 模式：使用 CustomInput
    const mtProps = restProps as Omit<MtInputProps, 'mode' | 'data-ui' | 'className' | 'trim' | 'pattern'>;
    return (
      <MInput
        ref={ref as React.Ref<React.ComponentRef<typeof MInput>>}
        data-ui={dataUi}
        className={clsx('msu-mt-input', className)}
        trim={trim}
        pattern={pattern}
        {...mtProps}
      />
    );
  }

  // Antd 模式：使用包装组件
  const antdProps = restProps as Omit<AntdInputProps, 'mode' | 'data-ui' | 'className' | 'trim' | 'pattern'>;
  return (
    <AntdInputWrapper
      ref={ref as React.Ref<React.ComponentRef<typeof AntInput>>}
      data-ui={dataUi}
      className={clsx('msu-input', className)}
      trim={trim}
      pattern={pattern}
      {...antdProps}
    />
  );
}) as React.ForwardRefExoticComponent<
  InputProps & React.RefAttributes<React.ComponentRef<typeof AntInput> | React.ComponentRef<typeof MInput>>
>;

Input.displayName = 'Input';

// 自定义 Password 组件，支持 mode
const Password = React.forwardRef<
  React.ComponentRef<typeof AntInputPassword> | React.ComponentRef<typeof MInput>,
  PasswordProps
>((props, ref) => {
  const { className, 'data-ui': dataUi = 'Input', ...restProps } = props;

  // 判断是否为 MT 模式
  if (props.mode === 'mt') {
    // MT 模式：使用 CustomInput，传递 inputType='password'
    const mtProps = restProps as Omit<MtPasswordProps, 'mode' | 'data-ui' | 'className'>;
    return (
      <MInput
        ref={ref as React.Ref<React.ComponentRef<typeof MInput>>}
        data-ui={dataUi}
        className={clsx('msu-mt-input', className)}
        inputType="password"
        {...mtProps}
      />
    );
  }

  // Antd 模式：使用 AntInputPassword
  return (
    <AntInputPassword
      ref={ref as React.Ref<React.ComponentRef<typeof AntInputPassword>>}
      data-ui={dataUi}
      className={clsx('msu-input', className)}
      {...(restProps as Omit<AntPasswordProps, 'data-ui' | 'className'>)}
    />
  );
}) as React.ForwardRefExoticComponent<
  PasswordProps & React.RefAttributes<React.ComponentRef<typeof AntInputPassword> | React.ComponentRef<typeof MInput>>
>;

Password.displayName = 'Input.Password';

// 将 antd Input 的子组件挂载到我们的 Input 上
(Input as typeof Input & {
  Group: typeof AntInputGroup;
  Search: typeof AntInputSearch;
  TextArea: typeof AntInputTextArea;
  Password: typeof AntInputPassword;
  OTP: typeof AntInputOTP;
}).Group = AntInputGroup;

(Input as typeof Input & {
  Group: typeof AntInputGroup;
  Search: typeof AntInputSearch;
  TextArea: typeof AntInputTextArea;
  Password: typeof AntInputPassword;
  OTP: typeof AntInputOTP;
}).Search = AntInputSearch;

(Input as typeof Input & {
  Group: typeof AntInputGroup;
  Search: typeof AntInputSearch;
  TextArea: typeof AntInputTextArea;
  Password: typeof AntInputPassword;
  OTP: typeof AntInputOTP;
}).TextArea = AntInputTextArea;

(Input as typeof Input & {
  Group: typeof AntInputGroup;
  Search: typeof AntInputSearch;
  TextArea: typeof AntInputTextArea;
  Password: typeof Password;
  OTP: typeof AntInputOTP;
}).Password = Password;

(Input as typeof Input & {
  Group: typeof AntInputGroup;
  Search: typeof AntInputSearch;
  TextArea: typeof AntInputTextArea;
  Password: typeof AntInputPassword;
  OTP: typeof AntInputOTP;
}).OTP = AntInputOTP;

export default Input as typeof Input & {
  Group: typeof AntInputGroup;
  Search: typeof AntInputSearch;
  TextArea: typeof AntInputTextArea;
  Password: typeof Password;
  OTP: typeof AntInputOTP;
};
