import { CalendarOutlined, CloseCircleFilled } from '@ant-design/icons';
import { DatePicker as AntDatePicker, Form } from 'antd';
import type { Dayjs } from 'dayjs';
import React, { useMemo, useState } from 'react';
import styles from './index.module.less';


interface BaseProps {
  'aria-label'?: string;
  disabled?: boolean;
  style?: React.CSSProperties;
  className?: string;
  label?: string;
  required?: boolean;
  format?: string;
  showTime?: boolean | Record<string, string>;
  size?: 'small' | 'middle' | 'large';
  /** error(#FF4D4F) / warning(#FAAD14)，主要体现在边框颜色 */
  status?: 'error' | 'warning';
}

/** 单日期 */
export interface DatePickerSingleProps extends BaseProps {
  mode?: 'date';
  value?: Dayjs | null;
  onChange?: (
    value: Dayjs | null,
    formattedValue: string
  ) => void;
  placeholder?: string;
}

/** 日期范围 */
export interface DatePickerRangeProps extends BaseProps {
  mode: 'range';
  value?: [Dayjs | null, Dayjs | null] | null;
  onChange?: (
    value: [Dayjs | null, Dayjs | null] | null,
    formattedValue: [string, string]
  ) => void;
  placeholder?: [string, string];
}

export type DatePickerProps =
  | DatePickerSingleProps
  | DatePickerRangeProps;

const DatePicker: React.FC<DatePickerProps> = (props) => {
  const {
    label,
    disabled = false,
    style,
    className,
    required = false,
    format = 'YYYY-MM-DD',
    size = 'middle',
    placeholder,
    showTime,
    status: statusProp,
  } = props;

  const formStatus = Form.Item.useStatus?.();
  const status = statusProp ?? (formStatus?.status === 'error' || formStatus?.status === 'warning' ? formStatus.status : undefined);

  const isRange = props.mode === 'range';
  const defaultPlaceHolder = props.mode === 'range' ? ['', ''] : ''
  const _holder = props.mode === 'range' ? (placeholder || defaultPlaceHolder) : (placeholder || defaultPlaceHolder)
  const isControlled = 'value' in props;

  const [innerValue, setInnerValue] = useState<any>(null);
  const [open, setOpen] = useState(false);

  const mergedValue = isControlled ? props.value : innerValue;

  /** label是否浮动 */
  const isFilled = useMemo(() => {
    if (isRange) {
      return !!(mergedValue?.[0] && mergedValue?.[1]) || open;
    }
    return !!mergedValue || open;
  }, [mergedValue, open, isRange]);

  const handleChange = (val: any) => {
    if (!isControlled) {
      setInnerValue(val);
    }

    if (isRange) {
      const formatted: [string, string] = [
        val?.[0]?.format(format) ?? '',
        val?.[1]?.format(format) ?? '',
      ];

      (props as DatePickerRangeProps).onChange?.(
        val,
        formatted
      );
    } else {
      const formatted = val ? val.format(format) : '';
      (props as DatePickerSingleProps).onChange?.(
        val,
        formatted
      );
    }
  };

  const handleClear = () => {
    handleChange(null);
  };

  const Picker = isRange ? AntDatePicker.RangePicker : AntDatePicker;

  return (
    <div
      className={
        [
          styles.custom,
          disabled ? styles.disabledText : '',
          className || '',
          styles[size],
          isFilled ? styles.floating : '',
          open ? styles.focused : '',
          status === 'error' ? styles.statusError : '',
          status === 'warning' ? styles.statusWarning : '',
        ].filter(Boolean).join(' ')
      }
      style={style}
    >
      {/* 输入区域 */}
      <div className={styles.input} >
        <Picker
          aria-label={props['aria-label'] || label}
          value={mergedValue}
          onChange={handleChange}
          open={open}
          onOpenChange={setOpen}
          disabled={disabled}
          format={format}
          suffixIcon={null}
          allowClear={false}
          placeholder={(isFilled ? _holder : defaultPlaceHolder) as any}
          showTime={showTime}
          classNames={{ popup: { root: styles.customDatePicker } }}
          style={{
            border: 'none',
            boxShadow: 'none',
            transform: 'translateY(12px)',
            opacity: 1,
          }}
        />
      </div>

      {/* 右侧 icon */}
      <div className={styles.suffix}>
        {(isRange
          ? mergedValue?.[0] && mergedValue?.[1]
          : mergedValue) && (
          <CloseCircleFilled
            className={styles.clearIcon}
            onClick={(e) => {
              e.stopPropagation();
              if (!disabled) handleClear();
            }}
          />
        )}
        <CalendarOutlined className={styles.calendarIcon} />
      </div>

      {/* 浮动标签 */}
      <div
        className={styles.label}
        onClick={() => !disabled && setOpen(true)}
      >
        <div
          className={styles.labelContent}
          style={{
            transform: isFilled
              ? `translateY(calc(-50% + ${size === 'small' ? 18 : 20}px)) scale(0.9)`
              : 'none',
            pointerEvents: 'none',
          }}
        >
          <label
            className={`${styles.labelText} ${required ? styles.required : ''}`}
          >
            {label}
          </label>
        </div>
      </div>

      {disabled && <div className={styles.disabledMask} />}
    </div>
  );
};
DatePicker.displayName = 'DatePicker';

export default DatePicker;