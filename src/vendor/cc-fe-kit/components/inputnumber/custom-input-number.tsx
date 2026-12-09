import { CloseCircleFilled } from '@ant-design/icons';
import { InputNumber } from 'antd';
import type { InputNumberProps } from 'antd/es/input-number';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import styles from './index.module.less';
export interface CustomInputNumberProps
  extends Omit<InputNumberProps, 'onChange'> {
  onChange?: (value: string | number | null) => void;
  required?: boolean;
  disabled?: boolean;
  style?: React.CSSProperties;
  labelStyle?: React.CSSProperties;
  rootStyle?: React.CSSProperties;
  className?: string;
  label?: string;
  suffix?: React.ReactNode;
  allowClear?: boolean;
  /**
   * 统一的前缀 class，用于全局样式 patch 时更好定位
   */
  'data-ui'?: string;
}

const CustomInputNumber = React.forwardRef<unknown, CustomInputNumberProps>(({
  label,
  value = '',
  defaultValue = '',
  onChange,
  required = false,
  style,
  labelStyle,
  rootStyle,
  suffix,
  id,
  disabled = false,
  allowClear,
  precision = 0,
  size = 'middle',
  status,
  'data-ui': dataUi,
  ...restProps
}, ref) => {
  const [isFilled, setIsFilled] = useState(false);
  const [inputValue, setInputValue] = useState<string | number | null>(
    value || defaultValue as string | number | null,
  ); // 输入框内显示的值
  const inputRef = useRef<React.ComponentRef<typeof InputNumber>>(null);
  // 合并外部 ref 和内部 ref
  React.useImperativeHandle(ref, () => inputRef.current as React.ComponentRef<typeof InputNumber>, []);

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
  const onBlur = () => {
    if (
      !(
        typeof inputValue === 'number' ||
        (typeof inputValue === 'string' && inputValue !== '')
      )
    ) {
      setIsFilled(false);
    }
  };

  const onChangeInput = (value: string | number | null) => {
    setInputValue(value);
    onChange?.(value);
  };

  useEffect(() => {
    const v = value || defaultValue;
    const hasValue = typeof v === 'number' || (typeof v === 'string' && v !== '');
    setIsFilled(hasValue);
    setInputValue(v as string | number | null);
  }, [value, defaultValue]);

  const onClear = useCallback((e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    setInputValue('');
    onChange?.(null);
    setIsFilled(false);
  }, [onChange]);

  // 从 style 中提取 width，应用到最外层
  const { width, ...restInputStyle } = style || {};
  const finalRootStyle = { ...rootStyle, width };

  // 根据 status 添加对应的 className
  const inputClassName = [
    styles.input,
    status === 'warning' ? styles.inputWarning : '',
    status === 'error' ? styles.inputError : '',
    'custom-form-error',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <div
      className={`${styles.custom} ${styles[`size${size.charAt(0).toUpperCase() + size.slice(1)}`]} ${disabled ? styles.disabledCustom : ''}`}
      onClick={handleClick}
      id={id}
      data-ui={dataUi}
      style={finalRootStyle}
    >
      <div
        className={inputClassName}
        style={{ ...restInputStyle, paddingRight: `${inputPadding}px` }}
      >
        <InputNumber
          {...restProps}
          disabled={false}
          value={inputValue}
          onChange={onChangeInput}
          onFocus={onFocus}
          onBlur={onBlur}
          controls={false}
          precision={precision}
          status={status}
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
            width: '100%',
          }}
          ref={inputRef as any}
        />
        {inputValue !== null &&
          inputValue !== undefined &&
          ((typeof inputValue === 'number' && !isNaN(inputValue)) ||
            (typeof inputValue === 'string' && inputValue !== '')) &&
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
}) as React.ForwardRefExoticComponent<
  CustomInputNumberProps & React.RefAttributes<unknown>
>;

CustomInputNumber.displayName = 'CustomInputNumber';

export default CustomInputNumber;
