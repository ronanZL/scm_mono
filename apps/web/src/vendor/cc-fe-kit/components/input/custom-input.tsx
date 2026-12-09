import { CloseCircleFilled } from '@ant-design/icons';
import { Input, InputRef } from 'antd';
import type { InputProps } from 'antd/es/input';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import styles from './index.module.less';

export interface CustomInputProps extends Omit<InputProps, 'onChange' | 'pattern'> {
  onChange?: (value: string | number) => void;
  required?: boolean;
  disabled?: boolean;
  style?: React.CSSProperties;
  labelStyle?: React.CSSProperties;
  rootStyle?: React.CSSProperties;
  className?: string;
  label: string;
  suffix?: React.ReactNode;
  /**
   * 输入框类型，用于区分普通输入框和密码框
   * @default 'text'
   */
  inputType?: 'text' | 'password';
  'data-ui'?: string;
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
}

const CustomInput = React.forwardRef<InputRef, CustomInputProps>(
  (
    {
      label,
      value = '',
      onChange,
      required = false,
      style,
      labelStyle,
      rootStyle,
      suffix,
      id,
      disabled = false,
      allowClear,
      inputType = 'text',
      size = 'middle',
      'data-ui': dataUi,
      trim = true,
      pattern,
      ...restProps
    },
    ref,
  ) => {
    const [isFilled, setIsFilled] = useState(false);
    const [inputValue, setInputValue] = useState(value); // 输入框内显示的值
    const inputRef = useRef<InputRef>(null);

    // 合并外部 ref 和内部 ref
    React.useImperativeHandle(ref, () => inputRef.current as InputRef, []);

    // 根据 inputType 决定使用 Input 还是 Input.Password
    const InputComponent = inputType === 'password' ? Input.Password : Input;

    // 根据 size 设置字体大小
    const fontSize = size === 'small' ? '14px' : '16px';

    // 根据 size 设置输入框的 padding 值
    const inputPadding = size === 'large' ? 16 : 12;

    // 根据 size 设置输入框的 translateY 偏移值
    const inputTranslateY = size === 'small' ? 10 : 12;

    // 根据 size 设置 label 的 translateY 偏移值
    const labelTranslateY = size === 'small' ? 16 : size === 'middle' ? 18 : 20;

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    inputRef.current?.focus();
  };
  const onFocus = () => {
    setIsFilled(true);
  };

  // 格式化函数：去除首尾空格，中间连续空格替换为单个空格
  // 如果设置了 pattern，则根据 pattern 进行格式化，保留 pattern 中的字符，删除其他字符
  const formatValue = useCallback(
    (val: string) => {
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
    },
    [trim, pattern],
  );

  const onBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    // 密码框不进行格式化处理
    if (inputType === 'password') {
      if (e.target.value === '') {
        setIsFilled(false);
      }
      return;
    }

    // 普通输入框进行格式化处理
    const formattedValue = formatValue(e.target.value);

    // 如果格式化后的值与输入的值不一致，则更新输入的值
    if (formattedValue !== e.target.value) {
      setInputValue(formattedValue);
      onChange?.(formattedValue);
    }

    if (formattedValue === '') {
      setIsFilled(false);
      return;
    }
  };

  const onChangeInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { value } = e.target;
    setInputValue(value);
    onChange?.(value);
  };

  useEffect(() => {
    // 如果 value 有值，则设置为已填充
    if (value) {
      setIsFilled(true);
    }

    setInputValue(value as string);
  }, [value]);

  const onClear = useCallback((e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    setInputValue('');
    onChange?.('');
  }, []);

  // 从 style 中提取 width，应用到最外层
  const { width, ...restInputStyle } = style || {};
  const finalRootStyle = { ...rootStyle, width };

  return (
    <div
      className={`${styles.custom} ${styles[`size${size.charAt(0).toUpperCase() + size.slice(1)}`]} ${disabled ? styles.disabledCustom : ''}`}
      onClick={handleClick}
      data-ui={dataUi}
      id={id}
      style={finalRootStyle}
    >
      <div
        className={`${styles.input} ${styles.inputError ?? ''} custom-form-error`}
        style={{ ...restInputStyle, paddingRight: inputType === 'password' ? 0 : `${inputPadding}px` }}
      >
        <InputComponent
          {...restProps}
          disabled={false}
          value={inputValue}
          onChange={onChangeInput}
          onFocus={onFocus}
          onBlur={onBlur}
          style={{
            border: 'none',
            boxShadow: 'none',
            padding: `0 ${inputPadding}px`,
            transform: isFilled ? `translateY(calc(${inputTranslateY}px))` : 'translateY(0px)',
            opacity: isFilled ? 1 : 0,
            backgroundColor: 'transparent',
            color: disabled ? 'rgba(0, 0, 0, 25%)' : 'inherit',
            transition: 'all 0.3s',
            fontSize,
          }}
          ref={inputRef}
          autoComplete="off"
        />
        {inputValue !== '' &&
          inputValue !== null &&
          inputValue !== undefined &&
          allowClear && (
            <div className={styles.suffix}>
              <CloseCircleFilled
                className={styles.clearIcon}
                onClick={onClear}
              />
            </div>
          )}
        {suffix && <div className={styles.suffix}>{suffix}</div>}
      </div>
      <div className={styles.label}>
        <div
          className={styles.labelContent}
          style={{
            transform: isFilled
              ? `translateY(calc(-50% + ${labelTranslateY}px)) scale(0.9)`
              : 'translateY(0px) scale(1)',
          }}
        >
          <label
            className={`${styles.labelText} ${required ? styles.required : ''} ${disabled ? styles.disabledText : ''}`}
            style={{
              ...labelStyle,
            }}
          >
            {label}
          </label>
        </div>
      </div>
      {disabled && (
        <div
          className={styles.disabledMask}
          onClick={e => e.stopPropagation()}
        />
      )}
    </div>
  );
  },
);

CustomInput.displayName = 'CustomInput';

export default CustomInput;
